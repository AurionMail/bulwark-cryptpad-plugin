// "Share link" on the Files page: a warning, then the link to copy.

import {
  createElement as h,
  type FocusEvent,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import { Alert, DialogButtons, Field, Input, Stack } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import type { ShareDialogProps } from './types.js';

type AccessMode = 'ro' | 'full';

export function ShareDialog({
  api,
  client,
  onResult,
  report,
  path,
  roPath,
}: ShareDialogProps): ReactNode {
  const t = api.i18n.t;
  const hasReadOnly = roPath !== undefined;

  const [mode, setMode] = useState<AccessMode>('ro');
  const [step, setStep] = useState<'access' | 'link'>(hasReadOnly ? 'access' : 'link');
  const [busy, setBusy] = useState(!hasReadOnly);
  const [error, setError] = useState<unknown>(null);
  const [link, setLink] = useState('');

  const create = async (targetPath: string, isCancelled?: () => boolean, ro = false): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const created = await client.share(targetPath, ro);
      if (isCancelled?.()) return;
      setLink(created.url);
      setStep('link');
    } catch (err) {
      if (isCancelled?.()) return;
      report?.(err);
      setError(err);
    } finally {
      if (!isCancelled?.()) {
        setBusy(false);
      }
    }
  };

  useEffect(() => {
    if (hasReadOnly) return;
    let cancelled = false;
    void create(path, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [client, hasReadOnly, path]);

  if (step === 'access') {
    return h(
      Stack,
      { gap: 4 },
      h(
        Field,
        { label: t('share.accessLabel'), hint: t('share.accessHint') },
        h(
          'div',
          { role: 'radiogroup', 'aria-label': t('share.accessLabel') },
          h(
            'label',
            null,
            h('input', {
              type: 'radio',
              name: 'share-access',
              value: 'ro',
              checked: mode === 'ro',
              onChange: () => setMode('ro'),
            }),
            ' ',
            t('share.readOnly'),
          ),
          h(
            'label',
            null,
            h('input', {
              type: 'radio',
              name: 'share-access',
              value: 'full',
              checked: mode === 'full',
              onChange: () => setMode('full'),
            }),
            ' ',
            t('share.fullAccess'),
          ),
        ),
      ),
      error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
      h(DialogButtons, {
        buttons: [
          { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
          { id: 'create', label: t('files.createLink'), variant: 'primary', busy },
        ],
        onClick: (id: string) => {
          if (id === 'cancel') onResult(null);
          else if (!busy) void create(path, undefined, mode === 'ro');
        },
      }),
    );
  }

  return h(
    Stack,
    { gap: 4 },
    h(Alert, { tone: 'info' }, t('share.warning')),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    link
      ? h(
          Field,
          { label: t('files.linkLabel'), hint: t('files.linkReady') },
          h(Input, {
            readOnly: true,
            value: link,
            onFocus: (event: FocusEvent<HTMLInputElement>) => event.target.select(),
          }),
        )
      : null,
    h(DialogButtons, {
      buttons: link
        ? [{ id: 'close', label: t('common.close'), variant: 'primary' }]
        : [
            { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
            ...(error
              ? [{ id: 'retry', label: t('common.retry'), variant: 'primary' as const, busy }]
              : []),
          ],
      onClick: (id: string) => {
        if (id === 'close') onResult({ url: link });
        else if (id === 'cancel') onResult(null);
        else if (id === 'retry' && !busy) void create(path, undefined, mode === 'ro');
      },
    }),
  );
}