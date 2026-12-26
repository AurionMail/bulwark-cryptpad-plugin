// The plugin's dialog (api.ui.openDialog with slot "plugin-dialog"). The
// `view` prop picks what it shows; every view but "account" needs a
// connection first. Buttons go in the host's footer (DialogButtons).

import {
  createElement as h,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createClient } from '../lib/client.js';
import { errorText, switchedError } from '../lib/errors.js';
import { getApi } from '../lib/host.js';
import { onOtherLogin, ownApi } from '../lib/auth/login.js';
import { AccountDialog, ConnectionDialogBody } from './account-dialog.js';
import { useConnection } from './connection-ui.js';
import { OffloadDialog } from './offload-dialog.js';
import type { DialogViewComponent, PluginDialogProps } from './types.js';
import { ShareDialog } from './share-dialog.js';
import { SaveDialog } from './save-dialog.js';
import { PickerDialog } from './picker-dialog.js';

// Note: PickerDialog, SaveDialog, ShareDialog restent typés comme DialogViewComponent
// tant qu'ils ne sont pas encore migrés en TS.
const VIEWS: Record<string, DialogViewComponent> = {
  picker: PickerDialog as unknown as DialogViewComponent,
  offload: OffloadDialog as unknown as DialogViewComponent,
  save: SaveDialog as unknown as DialogViewComponent,
  share: ShareDialog as unknown as DialogViewComponent,
};

export function registerView(name: string, component: DialogViewComponent): void {
  VIEWS[name] = component;
}

export function PluginDialog(props: PluginDialogProps): ReactNode {
  const [api] = useState(() => {
    const host = getApi();
    if (!host) throw new Error('Host API is unavailable.');
    return ownApi(host, props.login ?? null);
  });

  const latest = useRef(props);
  latest.current = props;

  // It is about the account it was opened for, so it closes with a switch to another one.
  useEffect(
    () =>
      onOtherLogin(api, () => {
        // The background says it for each file of the offer.
        if (latest.current.view !== 'offload') {
          api.toast?.error(errorText(api.i18n.t, switchedError()));
        }
        latest.current.onResult?.(null);
      }),
    [api],
  );

  const connection = useConnection(api);
  const client = useMemo(
    () => (connection.conn ? createClient(api, connection.conn) : null),
    [api, connection.conn],
  );

  if (props.view === 'account') {
    return h(AccountDialog, {
      api,
      connection,
      onResult: (res) => props.onResult?.(res),
    });
  }

  const View = VIEWS[props.view];
  if (!View) return null;

  if (connection.status !== 'connected' || !client) {
    // A large file whose offer can't go ahead (the sign-in expired): Cancel
    // attaches it as usual rather than leaving it out of the message.
    const cancelled = props.view === 'offload' ? { action: 'attach' } : null;
    return h(ConnectionDialogBody, {
      api,
      connection,
      onCancel: () => props.onResult?.(cancelled),
    });
  }

  return h(View, { ...props, api, client, report: connection.report });
}