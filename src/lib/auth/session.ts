import { getCryptPadCredentials } from './auth.js';
import { cryptpadConfig } from './config.js';
import { CpError, errorFromException, switchedError } from '../errors.js';
import { LOGIN_KEY } from './login.js';
import { openProxySession } from '../proxy-session.js';
import type { CryptPadCredentials, PluginHostApi, SessionContext } from '../types.js';

// Une session CryptPad (via iframe proxy) par frame et par compte mail.

export const SIGNED_OUT_KEY = 'signedOut';
const CONNECT_TIMEOUT_MS = 45_000;

interface CurrentSessionEntry {
  login: string | null;
  promise: Promise<SessionContext>;
}

let current: CurrentSessionEntry | null = null;

export function closeSession(): void {
  const old = current;
  current = null;
  old?.promise.then(
    ({ session }) => session.close(),
    () => {},
  );
}

export async function credentialsFor(api: PluginHostApi): Promise<CryptPadCredentials | null> {
  if (await api.storage.get<boolean>(SIGNED_OUT_KEY)) return null;
  const { serverUrl } = await cryptpadConfig(api);
  return getCryptPadCredentials({ api, serverUrl });
}

async function open(api: PluginHostApi): Promise<SessionContext> {
  const credentials = await credentialsFor(api);
  if (!credentials) throw new CpError('not_connected');
  const config = await cryptpadConfig(api);

  const controller = new AbortController();
  const connecting = openProxySession({ config, credentials, signal: controller.signal });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  connecting.then(
    (s) => {
      if (late) s.close();
    },
    () => {},
  );

  try {
    const session = await Promise.race([
      connecting,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          late = true;
          controller.abort();
          reject(new CpError('timeout'));
        }, CONNECT_TIMEOUT_MS);
      }),
    ]);
    const user = credentials.label || credentials.username || 'SSO';
    return { session, config, user, uploads: Promise.resolve() };
  } catch (err) {
    throw errorFromException(err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** La session du compte actif : { session, config, user, uploads }. */
export async function getSession(api: PluginHostApi): Promise<SessionContext> {
  if (api.isActive && !(await api.isActive())) throw switchedError();
  const loginRecord = await api.storage.get<{ id?: string }>(LOGIN_KEY);
  const login = loginRecord?.id ?? null;
  if (current && current.login !== login) closeSession();
  if (!current) {
    const mine: CurrentSessionEntry = { login, promise: open(api) };
    current = mine;
    mine.promise.catch(() => {
      if (current === mine) current = null;
    });
  }
  return current.promise;
}