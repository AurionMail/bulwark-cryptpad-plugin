// "Share link" on the Files page: a warning, then the link to copy.

import { createElement as h, type FocusEvent, type ReactNode, useState } from 'react';
import { Alert, DialogButtons, Field, Input, Stack } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import type { ShareDialogProps } from './types.js';

export function ShareDialog({
  api,
  client,
  onResult,
  report,
  path,
}: ShareDialogProps): ReactNode {
  const t = api.i18n.t;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [link, setLink] = useState('');

  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const created = await client.share(path);
      setLink(created.url);
    } catch (err) {
      report?.(err);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    return h(
      Stack,
      { gap: 4 },
      h(
        Field,
        { label: t('files.linkLabel'), hint: t('files.linkReady') },
        h(Input, {
          readOnly: true,
          value: link,
          onFocus: (event: FocusEvent<HTMLInputElement>) => event.target.select(),
        }),
      ),
      h(DialogButtons, {
        buttons: [{ id: 'close', label: t('common.close'), variant: 'primary' }],
        onClick: () => onResult({ url: link }),
      }),
    );
  }

  return h(
    Stack,
    { gap: 4 },
    h(Alert, { tone: 'info' }, t('share.warning')),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'create', label: t('files.createLink'), variant: 'primary', busy },
      ],
      onClick: (id: string) => {
        if (id === 'cancel') onResult(null);
        else if (!busy) void create();
      },
    }),
  );
}