// "From CryptPad" in the composer's Attach menu: pick files, then attach
// copies to that composer (api.composer.attach with the click's
// composerId) or share them as links.

import { createElement as h, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ButtonVariant,
  DialogButtons,
  ProgressBar,
  Row,
  Spinner,
  Stack,
  Text,
} from '@plugin-host/ui';
import { attachEntries, shareEntries } from '../lib/attach.js';
import { CpError, errorText } from '../lib/errors.js';
import { PICKER_FOLDER_KEY } from '../lib/places.js';
import type { DriveEntry } from '../lib/types.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';
import type { PickerDialogProps } from './types.js';

type PickerBusyState =
  | { kind: 'attach'; index: number; count: number; loaded: number; total: number; name: string }
  | { kind: 'share' }
  | null;

export function PickerDialog({
  api,
  client,
  onResult,
  report,
  composerId,
}: PickerDialogProps): ReactNode {
  const t = api.i18n.t;
  const [path, setPath] = useState('/');
  const [selected, setSelected] = useState(() => new Map() as Map<string, DriveEntry>);
  const [busy, setBusy] = useState<PickerBusyState>(null);
  const [error, setError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);
  const browser = useBrowser({ api, client, path, onError: report });

  useEffect(() => {
    api.storage
      .get<unknown>(PICKER_FOLDER_KEY)
      .then((p) => {
        if (typeof p === 'string' && p) setPath(p);
      })
      .catch(() => {});
    return () => abortRef.current?.abort();
  }, [api]);

  const navigate = (p: string): void => {
    setPath(p);
    void api.storage.set(PICKER_FOLDER_KEY, p).catch(() => {});
  };

  const toggle = (entry: DriveEntry): void =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(entry.path)) next.delete(entry.path);
      else next.set(entry.path, entry);
      return next;
    });

  const entries = useMemo(() => [...selected.values()], [selected]);

  const fail = (err: unknown): void => {
    setBusy(null);
    if (err instanceof CpError && err.code === 'cancelled') return;
    report?.(err);
    setError(err);
  };

  const attach = async (): Promise<void> => {
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    let attached = 0;
    setBusy({
      kind: 'attach',
      index: 0,
      count: entries.length,
      loaded: 0,
      total: entries[0]?.size || 0,
      name: entries[0]?.name ?? '',
    });
    try {
      if (!composerId) throw new CpError('attach_refused');
      const attachFn = api.composer?.attach;
      if (!attachFn) throw new CpError('attach_refused');

      await attachEntries(api, client, entries, {
        signal: controller.signal,
        onProgress: (p) => setBusy({ kind: 'attach', ...p }),
        onAttach: async (blob) => {
          const ok = await (attachFn as unknown as (id: string, payload: typeof blob) => Promise<boolean>)(
            composerId,
            blob,
          );
          if (ok !== false) attached++;
          return ok;
        },
      });
      onResult({ action: 'attach', attached });
    } catch (err) {
      if (attached) {
        const done = new Set(entries.slice(0, attached).map((e) => e.path));
        setSelected((prev) => new Map([...prev].filter(([p]) => !done.has(p))));
        api.toast?.success(t('composer.attached', { count: attached }));
      }
      fail(err);
    }
  };

  const shareLinks = async (): Promise<void> => {
    setError(null);
    setBusy({ kind: 'share' });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      onResult({
        action: 'links',
        links: await shareEntries(client, entries, { signal: controller.signal }),
      });
    } catch (err) {
      fail(err);
    }
  };

  const none = !entries.length;
  const attachButton = {
    id: 'attach',
    label: t('picker.attach'),
    variant: 'primary' as ButtonVariant,
    disabled: none || Boolean(busy),
    busy: busy?.kind === 'attach',
  };
  const linksButton = {
    id: 'links',
    label: t('picker.createLinks'),
    variant: 'secondary' as ButtonVariant,
    disabled: none || Boolean(busy),
    busy: busy?.kind === 'share',
  };
  const buttons = [
    { id: 'cancel', label: t('common.cancel'), variant: 'secondary' as ButtonVariant },
    linksButton,
    attachButton,
  ];
  const click = (id: string): void => {
    if (id === 'cancel') {
      if (busy) abortRef.current?.abort();
      else onResult(null);
    } else if (id === 'attach') void attach();
    else if (id === 'links') void shareLinks();
  };

  const fraction =
    busy?.kind === 'attach' && busy.total ? busy.loaded / busy.total : null;

  const errorMessage =
    error instanceof CpError && error.code === 'attach_refused' && error.detail
      ? t('error.attach_refused_name', { name: error.detail })
      : errorText(t, error);

  return h(
    Stack,
    { gap: 3 },
    h(
      Row,
      { gap: 2, wrap: false },
      ...browserBar({ api, browser, path, onNavigate: navigate, compact: true }),
    ),
    h(BrowserList, { api, browser, mode: 'files', selected, onNavigate: navigate, onToggle: toggle }),
    entries.length
      ? h(Text, { tone: 'muted', size: 'xs' }, t('picker.selected', { count: entries.length }))
      : null,
    entries.length ? h(Text, { tone: 'muted', size: 'xs' }, t('share.warning')) : null,
    busy?.kind === 'attach'
      ? h(
          Stack,
          { gap: 2 },
          h(
            Text,
            { size: 'xs' },
            t('picker.downloading', {
              name: busy.name,
              index: busy.index + 1,
              count: busy.count,
            }),
          ),
          h(ProgressBar, { value: fraction, label: t('picker.progress') }),
        )
      : null,
    busy?.kind === 'share' ? h(Spinner, { label: t('picker.sharing') }) : null,
    error ? h('div', { role: 'alert' }, h(Text, { tone: 'danger' }, errorMessage)) : null,
    h(DialogButtons, { buttons, onClick: click }),
  );
}