// A page or settings row that starts anew when another mail account becomes
// active: nothing on screen, and nothing still running, carries over.

import { Fragment, createElement as h, type ReactNode, useEffect, useState } from 'react';
import { getApi } from '../lib/host.js';
import { onOtherLogin, type ScopedPluginHostApi, ownApi } from '../lib/auth/login.js';

export interface PerLoginProps {
  render: (api: ScopedPluginHostApi) => ReactNode;
}

interface PerLoginState {
  turn: number;
  api: ScopedPluginHostApi;
}

/** `render(api)` draws the part, with the api of the account it is for. */
export function PerLogin({ render }: PerLoginProps): ReactNode {
  const [now, setNow] = useState<PerLoginState>(() => {
    const api = getApi();
    if (!api) throw new Error('Host API is unavailable.');
    return { turn: 0, api: ownApi(api) };
  });

  useEffect(
    () =>
      onOtherLogin(now.api, () => {
        const api = getApi();
        if (!api) return;
        setNow((prev) => ({ turn: prev.turn + 1, api: ownApi(api) }));
      }),
    [now],
  );

  return h(Fragment, { key: now.turn }, render(now.api));
}