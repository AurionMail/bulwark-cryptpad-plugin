// The connection state and what the user sees about it, shared by every slot.

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import {
  Button, ErrorState, SettingRow, Skeleton, Spinner, Stack,
} from '@plugin-host/ui';
import {
  CONNECTION_KEY, allowConnection, disconnect, getConnection, rememberedConnection,
} from '../lib/connection.js';
import { errorText, needsSignIn } from '../lib/errors.js';
import { hostOf } from '../lib/format.js';
import { connectedText } from '../lib/account.js';

/** status: loading | disconnected | connected | expired | error */
export function useConnection(api) {
  const [state, setState] = useState({ status: 'loading' });
  const mounted = useRef(true);

  useEffect(() => {
    let live = true;
    void rememberedConnection(api).then((seen) => {
      if (!live || !seen) return;
      setState((now) => (now.status !== 'loading' ? now : seen.connected ? { status: 'connected', conn: seen.conn } : { status: 'disconnected' }));
    });
    const off = api.storage.onChange?.(CONNECTION_KEY, ({ value }) => {
      if (live && value?.connected === false) setState((now) => (now.status === 'connected' ? { status: 'disconnected' } : now));
    });
    return () => { live = false; if (typeof off === 'function') off(); };
  }, [api]);

  const set = (next) => { if (mounted.current) setState(next); };

  const refresh = useCallback(async () => {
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
    return () => { mounted.current = false; };
  }, [refresh]);

  const connect = useCallback(async () => {
    set({ status: 'loading' });
    try {
      await allowConnection(api);
      const conn = await refresh();
      if (conn) api.toast.success(api.i18n.t('connect.done', { host: hostOf(conn.origin) }));
      else api.toast.error(api.i18n.t('error.not_connected'));
      return conn;
    } catch (err) {
      set({ status: 'error', error: err });
      return null;
    }
  }, [api, refresh]);

  const signOut = useCallback(async () => {
    try {
      await disconnect(api);
    } catch (err) {
      api.toast.error(errorText(api.i18n.t, err));
    }
    await refresh();
  }, [api, refresh]);

  /** Call with any error from a request: switches to "expired" when the sign-in stopped working. */
  const report = useCallback((err) => {
    if (needsSignIn(err)) set({ status: 'expired', error: err });
  }, []);

  return { ...state, refresh, connect, signOut, report };
}

/** Title and text for a connection that isn't usable (yet). */
export function connectionMessage(t, c) {
  if (c.status === 'loading') return { icon: 'cloud', title: t('connect.checking') };
  if (c.status === 'expired') return { icon: 'lock', title: t('connect.expiredTitle'), text: t('connect.expired') };
  if (c.status === 'error') return { icon: 'alert-triangle', title: t('error.unknown'), text: errorText(t, c.error) };
  return { icon: 'cloud', title: t('connect.title'), text: t('connect.intro') };
}

/** The main button for a connection that isn't usable, or null. */
export function connectLabel(t, c) {
  if (c.status === 'disconnected' || c.status === 'error') return t('connect.button');
  if (c.status === 'expired') return t('connect.again');
  return null;
}

/** The not-connected states for the page and dialog bodies. */
export function ConnectionEmpty({ api, connection, actions = true, compact = false }) {
  const t = api.i18n.t;
  const c = connection;
  if (c.status === 'loading') return h(Skeleton, { lines: 6, label: t('connect.checking') });
  const m = connectionMessage(t, c);
  const buttons = actions && connectLabel(t, c)
    ? h(Button, { icon: 'cloud', onClick: () => void c.connect() }, connectLabel(t, c))
    : null;
  return h(ErrorState, { icon: m.icon, title: m.title, description: m.text, actions: buttons, compact });
}

/** The plugin's row in Settings. */
export function ConnectionSettings({ api, connection }) {
  const t = api.i18n.t;
  const c = connection;
  let row;
  if (c.status === 'connected') {
    row = h(SettingRow, { label: connectedText(t, c.conn) },
      h(Button, { variant: 'secondary', onClick: () => void c.signOut() }, t('connect.disconnect')));
  } else if (c.status === 'loading') {
    row = h(SettingRow, { label: connectionMessage(t, c).title }, h(Spinner, {}));
  } else {
    const m = connectionMessage(t, c);
    row = h(SettingRow, { label: m.title, description: m.text },
      h(Button, { onClick: () => void c.connect() }, connectLabel(t, c)));
  }
  return h(Stack, { gap: 2 }, row);
}
