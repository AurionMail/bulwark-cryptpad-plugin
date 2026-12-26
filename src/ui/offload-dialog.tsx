// The offer for large attachments: upload them to CryptPad and put Download
// buttons in the message instead. It only asks; lib/offload.js uploads once
// it is closed, so the user can go on writing. It comes back with the
// `problem` when that failed.

import { createElement as h, type ReactNode } from 'react';
import { Alert, ButtonVariant, DialogButtons, Row, Stack, Text } from '@plugin-host/ui';
import { CpError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import type { OffloadDialogProps } from './types.js';

/** `limit`: null when the files could be attached, else the mail server's limit in bytes (0 when unknown). */
export function OffloadDialog({
  api,
  onResult,
  files,
  limit,
  problem,
}: OffloadDialogProps): ReactNode {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale();
  const attachable = limit === null || limit === undefined;
  const buttons = [
    attachable
      ? { id: 'attach', label: t('offload.attachNormally'), variant: 'secondary' as ButtonVariant }
      : { id: 'cancel', label: t('common.cancel'), variant: 'secondary' as ButtonVariant },
    { id: 'upload', label: problem ? t('offload.resume') : t('offload.upload'), variant: 'primary' as ButtonVariant },
  ];
  const click = (id: string): void => {
    if (id === 'upload') onResult({ action: 'upload' });
    else if (id === 'attach') onResult({ action: 'attach' });
    else if (id === 'cancel') onResult(null);
  };
  return h(
    Stack,
    { gap: 4 },
    h(
      Stack,
      { gap: 1 },
      ...files.map((file, i) =>
        h(
          Row,
          { key: i, gap: 3, justify: 'between', wrap: false },
          h(Text, { truncate: true }, file.name),
          h(Text, { tone: 'muted' }, formatSize(file.size, locale)),
        ),
      ),
    ),
    problem
      ? h(
          Alert,
          { tone: 'danger', icon: 'alert-triangle' },
          errorText(t, new CpError(problem.code, problem)),
        )
      : h(
          Text,
          null,
          limit ? t('offload.askTooLarge', { limit: formatSize(limit, locale) }) : t('offload.ask'),
        ),
    h(Text, { tone: 'muted', size: 'xs' }, t('share.warning')),
    h(DialogButtons, { buttons, onClick: click }),
  );
}