// Which mail account a piece of work belongs to.
//
// The webmail answers every call for the account that is active at that
// moment, and a page, a dialog or an upload can outlive a switch to another
// account. The plugin's storage is kept per account, so an id in it says
// which one is active. The background writes it (noteLogin), after a switch
// with the time, which all frames of the plugin hear.

import { switchedError } from '../errors.js';
import type { OpenDialogOptions, PluginHostApi } from '../types.js';

export const LOGIN_KEY = 'login';

type AccountArea = 'storage' | 'email' | 'jmap' | 'compose' | 'composer' | 'ui';

/** The calls that read, keep or send something of the active account, or open a dialog about it. */
const ACCOUNT_CALLS: Record<AccountArea, readonly string[]> = {
  storage: ['get', 'set', 'remove'],
  email: ['get', 'getRaw', 'getAttachment'],
  jmap: ['uploadBlob'],
  compose: ['open'],
  composer: ['attach'],
  ui: ['openDialog', 'prompt', 'setOfferedSlots'],
};

export type ScopedPluginHostApi = PluginHostApi & {
  isActive: () => Promise<boolean>;
};

interface LoginRecord {
  id?: string;
  at?: number;
}

async function activeLogin(api: PluginHostApi): Promise<string | null> {
  try {
    const record = await api.storage.get<LoginRecord>(LOGIN_KEY);
    return record?.id ?? null;
  } catch {
    return null;
  }
}

/** For the background, at start and after each switch: names the active account in its storage. */
export async function noteLogin(
  api: PluginHostApi,
  { switched = false }: { switched?: boolean } = {},
): Promise<void> {
  const known = await activeLogin(api);
  if (known && !switched) return;
  const id = known ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  try {
    await api.storage.set(LOGIN_KEY, { id, at: Date.now() } satisfies LoginRecord);
  } catch {
    /* storage full or blocked */
  }
}

type CallableMethod = (...args: unknown[]) => Promise<unknown>;

/**
 * The api for work of the account that is active now, or of the one `login`
 * names (`login` among a dialog's props). While another account is active,
 * the calls above reject with switchedError() and never reach the webmail.
 * A request that went out before a switch still ends for its own account.
 */
export function ownApi(
  api: PluginHostApi,
  login: string | null | Promise<string | null> = activeLogin(api),
): ScopedPluginHostApi {
  const mine = Promise.resolve(login);
  const isActive = async (): Promise<boolean> => {
    const [own, active] = await Promise.all([mine, activeLogin(api)]);
    return own === active;
  };
  const own = Object.create(api, { isActive: { value: isActive } }) as ScopedPluginHostApi;

  for (const [area, names] of Object.entries(ACCOUNT_CALLS) as Array<[AccountArea, readonly string[]]>) {
    const rawArea = api[area] as Record<string, CallableMethod | undefined> | undefined;
    if (!rawArea) continue;
    const calls: PropertyDescriptorMap = {};
    for (const name of names) {
      const fn = rawArea[name];
      if (typeof fn !== 'function') continue;
      calls[name] = {
        value: async (...args: unknown[]): Promise<unknown> => {
          if (!(await isActive())) throw switchedError();
          if (name !== 'openDialog') return fn.apply(rawArea, args);
          const [options] = args as [OpenDialogOptions];
          const id = await mine;
          const nextOptions: OpenDialogOptions =
            id === null
              ? options
              : { ...options, extraProps: { ...options.extraProps, login: id } };
          return fn.call(rawArea, nextOptions);
        },
      };
    }
    Object.defineProperty(own, area, { value: Object.create(rawArea, calls) });
  }
  return own;
}

/** Calls `listener` once, when another account than that of `own` is active. Returns how to stop. */
export function onOtherLogin(own: ScopedPluginHostApi, listener: () => void): () => void {
  let live = true;
  const check = async (): Promise<void> => {
    if ((await own.isActive()) || !live) return;
    live = false;
    listener();
  };
  const off = own.storage.onChange?.(LOGIN_KEY, () => {
    void check();
  });
  void check();
  return () => {
    live = false;
    if (typeof off === 'function') off();
  };
}