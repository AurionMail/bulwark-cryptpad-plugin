// The CryptPad account behind the connection, opened from the Files page:
// which account it is, use another one, disconnect.

import { createElement as h, type ReactNode } from 'react';
import { ButtonVariant, DialogButtons, Stack, Text } from '@plugin-host/ui';
import { connectedText } from '../lib/account.js';
import { ConnectionEmpty, connectLabel } from './connection-ui.js';
import type { AccountDialogProps, ConnectionDialogBodyProps } from './types.js';

export function AccountDialog({ api, connection, onResult }: AccountDialogProps): ReactNode {
  const t = api.i18n.t;
  const close = { id: 'close', label: t('common.close'), variant: 'secondary' as ButtonVariant };
  if (connection.status === 'connected') {
    return h(
      Stack,
      { gap: 3 },
      h(Text, { weight: 'medium' }, connectedText(t, connection.conn)),
      h(Text, { tone: 'muted', size: 'xs' }, t('settings.privacy')),
      h(DialogButtons, {
        buttons: [
          close,
          { id: 'disconnect', label: t('connect.disconnect'), variant: 'primary' },
        ],
        onClick: (id: string) => {
          if (id === 'close') onResult({ changed: false });
          else if (id === 'disconnect') void connection.signOut().then(() => onResult({ changed: true }));
        },
      }),
    );
  }
  return h(ConnectionDialogBody, {
    api,
    connection,
    onCancel: () => onResult({ changed: true }),
  });
}

/** A dialog body for a connection that isn't usable yet, with its buttons in the footer. */
export function ConnectionDialogBody({
  api,
  connection,
  onCancel,
}: ConnectionDialogBodyProps): ReactNode {
  const t = api.i18n.t;
  const cancel = { id: 'cancel', label: t('common.cancel'), variant: 'secondary' as ButtonVariant };
  const label = connectLabel(t, connection);
  const buttons = label
    ? [cancel, { id: 'connect', label, variant: 'primary' as ButtonVariant }]
    : [cancel];
  return h(
    Stack,
    { gap: 0 },
    h(ConnectionEmpty, { api, connection, actions: false, compact: true }),
    h(DialogButtons, {
      buttons,
      onClick: (id: string) => {
        if (id === 'cancel') onCancel();
        else if (id === 'connect') void connection.connect();
      },
    }),
  );
}