// The connection state and what the user sees about it, shared by every slot.

import { createElement as h, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorState, SettingRow, Skeleton, Spinner, Stack } from '@plugin-host/ui';
import { connectedText } from '../lib/account.js';
import {
  CONNECTION_KEY,
  allowConnection,
  disconnect,
  getConnection,
  rememberedConnection,
} from '../lib/connection.js';
import { errorText, needsSignIn } from '../lib/errors.js';
import { hostOf } from '../lib/format.js';
import type { CryptPadConnection, PluginHostApi, TranslateFn } from '../lib/types.js';
import type { ConnectionState, ConnectionStatus } from './types.js';
import { openCryptpadSession } from '../lib/broadcast/master-plugin-aurion.js';

interface InternalConnectionState {
  status: ConnectionStatus;
  conn?: CryptPadConnection;
  error?: unknown;
}

interface StorageChangePayload {
  value?: { connected?: boolean };
}

/** status: loading | disconnected | connected | expired | error */
export function useConnection(api: PluginHostApi): ConnectionState {
  const [state, setState] = useState<InternalConnectionState>({ status: 'loading' });
  const mounted = useRef(true);

  useEffect(() => {
    let live = true;
    void rememberedConnection(api).then((seen) => {
      if (!live || !seen) return;
      setState((now) =>
        now.status !== 'loading'
          ? now
          : seen.connected
            ? { status: 'connected', conn: seen.conn }
            : { status: 'disconnected' },
      );
    });
    const off = api.storage.onChange?.(CONNECTION_KEY, (payload?: unknown) => {
      const change = payload as StorageChangePayload | undefined;
      if (live && change?.value?.connected === false) {
        setState((now) => (now.status === 'connected' ? { status: 'disconnected' } : now));
      }
    });
    return () => {
      live = false;
      if (typeof off === 'function') off();
    };
  }, [api]);

  const set = (next: InternalConnectionState): void => {
    if (mounted.current) setState(next);
  };

  const refresh = useCallback(async (): Promise<CryptPadConnection | null> => {
    try {
      const conn = await getConnection(api);
      set(conn ? { status: 'connected', conn } : { status: 'disconnected' });
      return conn;
    } catch (err) {
      set({ status: needsSignIn(err) ? 'expired' : 'error', error: err });
      return null;
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const connect = useCallback(async (): Promise<CryptPadConnection | null> => {
    set({ status: 'loading' });
    try {
      await allowConnection(api);
      const conn = await refresh();
      if (conn) api.toast?.success(api.i18n.t('connect.done', { host: hostOf(conn.origin) }));
      else api.toast?.error(api.i18n.t('error.not_connected'));
      return conn;
    } catch (err) {
      set({ status: 'error', error: err });
      return null;
    }
  }, [api, refresh]);

  const signOut = useCallback(async (): Promise<void> => {
    try {
      await disconnect(api);
    } catch (err) {
      api.toast?.error(errorText(api.i18n.t, err));
    }
    await refresh();
  }, [api, refresh]);

  /** Call with any error from a request: switches to "expired" when the sign-in stopped working. */
  const report = useCallback((err: unknown): void => {
    if (needsSignIn(err)) set({ status: 'expired', error: err });
  }, []);

  return { ...state, refresh, connect, signOut, report };
}

/** Title and text for a connection that isn't usable (yet). */
export function connectionMessage(
  t: TranslateFn,
  c: InternalConnectionState,
): { icon: string; title: string; text?: string } {
  if (c.status === 'loading') return { icon: 'cloud', title: t('connect.checking') };
  if (c.status === 'expired') {
    return { icon: 'lock', title: t('connect.expiredTitle'), text: t('connect.expired') };
  }
  if (c.status === 'error') {
    return { icon: 'alert-triangle', title: t('error.unknown'), text: errorText(t, c.error) };
  }
  return { icon: 'cloud', title: t('connect.title'), text: t('connect.intro') };
}

/** The main button for a connection that isn't usable, or null. */
export function connectLabel(t: TranslateFn, c: InternalConnectionState): string | null {
  if (c.status === 'disconnected' || c.status === 'error') return t('connect.button');
  if (c.status === 'expired') return t('connect.again');
  return null;
}

export interface ConnectionEmptyProps {
  api: PluginHostApi;
  connection: ConnectionState;
  actions?: boolean;
  compact?: boolean;
}

/** The not-connected states for the page and dialog bodies. */
export function ConnectionEmpty({
  api,
  connection,
  actions = true,
  compact = false,
}: ConnectionEmptyProps): ReactNode {
  const t = api.i18n.t;
  if (connection.status === 'loading') {
    return h(Skeleton, { lines: 6, label: t('connect.checking') });
  }
  const m = connectionMessage(t, connection);
  const label = connectLabel(t, connection);
  const buttons =
    actions && label
      ? h(Button, { icon: 'external-link', onClick: () => void openCryptpadSession(true) }, t('connect.openCryptpad'))
      : null;
  return h(ErrorState, {
    icon: m.icon,
    title: m.title,
    onRetry: () => void connection.connect(),
    retryLabel: label ?? undefined,
    description: m.text,
    actions: buttons,
    compact,
  });
}

export interface ConnectionSettingsProps {
  api: PluginHostApi;
  connection: ConnectionState;
}

/** The plugin's row in Settings. */
export function ConnectionSettings({ api, connection }: ConnectionSettingsProps): ReactNode {
  const t = api.i18n.t;
  let row: ReactNode;
  if (connection.status === 'connected') {
    row = h(
      SettingRow,
      { label: connectedText(t, connection.conn) },
      h(Button, { variant: 'secondary', onClick: () => void connection.signOut() }, t('connect.disconnect')),
    );
  } else if (connection.status === 'loading') {
    row = h(SettingRow, { label: connectionMessage(t, connection).title }, h(Spinner, {}));
  } else {
    const m = connectionMessage(t, connection);
    row = h(
      SettingRow,
      { label: m.title, description: m.text },
      h(Button, { onClick: () => void connection.connect() }, connectLabel(t, connection)),
    );
  }
  return h(Stack, { gap: 2 }, row);
}