// The CryptPad page (api.ui.setPages, slot "app-page"), laid out like the
// Files app: a toolbar with the path, search and actions, the files below.
// Upload, download, share, and attach a file to a new message.

import {
  createElement as h,
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Button,
  EmptyState,
  ListRow,
  Page,
  ProgressBar,
  RowAction,
  Stack,
  Text,
  Toolbar,
  ToolbarButton,
  ToolbarSpacer,
  useSlotProps,
} from '@plugin-host/ui';
import { accountName } from '../lib/account.js';
import { type CryptPadClient, createClient } from '../lib/client.js';
import { CpError, errorText, isSwitched } from '../lib/errors.js';
import {
  attachToNewMessage,
  canDownload,
  createFolder,
  downloadToComputer,
} from '../lib/files.js';
import { formatSize } from '../lib/format.js';
import type { ScopedPluginHostApi } from '../lib/auth/login.js';
import { uploadInto } from '../lib/save.js';
import type { DriveEntry } from '../lib/types.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';
import { ConnectionEmpty, useConnection } from './connection-ui.js';
import { PerLogin } from './per-login.js';
import type { ConnectionState } from './types.js';
import { openCryptpadSession } from '../lib/broadcast/master-plugin-aurion.js';

type UploadJobState = 'running' | 'paused' | 'done' | 'error';

interface UploadJob {
  id: string;
  file: File;
  folder: string;
  target?: string;
  state: UploadJobState;
  loaded: number;
  total: number;
  error?: unknown;
}

interface SlotProps {
  deviceType?: string;
}

/** On a phone the toolbar folds its labels and the search: the app says which device it is. */
function useNarrow(): boolean {
  const slotProps = (useSlotProps as (() => SlotProps | undefined) | undefined)?.();
  return slotProps?.deviceType === 'mobile';
}

interface UploadRowProps {
  api: ScopedPluginHostApi;
  job: UploadJob;
  onResume: (job: UploadJob) => void;
  onCancel: (job: UploadJob) => void;
  onDiscard: (job: UploadJob) => void;
}

/** An upload as a row at the top of the list: name, progress, and what can be done. */
function UploadRow({ api, job, onResume, onCancel, onDiscard }: UploadRowProps): ReactNode {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const status: ReactNode =
    job.state === 'running'
      ? h(
          Stack,
          { gap: 1 },
          t('files.statusProgress', {
            loaded: formatSize(job.loaded, locale),
            total: formatSize(job.total, locale),
          }),
          h(ProgressBar, {
            value: job.total ? job.loaded / job.total : null,
            label: job.file.name,
          }),
        )
      : job.state === 'paused'
        ? t('files.statusPaused')
        : job.state === 'done'
          ? t('files.statusDone')
          : errorText(t, job.error);

  const actions: ReactNode =
    job.state === 'running'
      ? h(RowAction, { icon: 'x', label: t('common.cancel'), onClick: () => onCancel(job) })
      : job.state === 'done'
        ? h(RowAction, { icon: 'x', label: t('files.discard'), onClick: () => onDiscard(job) })
        : [
            h(RowAction, {
              key: 'resume',
              icon: 'player-play',
              label: t('files.resume'),
              onClick: () => onResume(job),
            }),
            h(RowAction, {
              key: 'discard',
              icon: 'trash',
              label: t('files.discard'),
              danger: true,
              onClick: () => onDiscard(job),
            }),
          ];

  return h(ListRow, {
    title: job.file.name,
    fileName: job.file.name,
    subtitle: status,
    actions,
  });
}

export function FilesPage(): ReactNode {
  return h(PerLogin, { render: (api) => h(Files, { api }) });
}

function Files({ api }: { api: ScopedPluginHostApi }): ReactNode {
  const connection = useConnection(api);
  const client = useMemo(
    () => (connection.conn ? createClient(api, connection.conn) : null),
    [api, connection.conn],
  );
  if (connection.status !== 'connected' || !client) {
    return h(Page, { flush: true }, h(ConnectionEmpty, { api, connection }));
  }
  return h(FilesBrowser, { api, client, connection });
}

interface FilesBrowserProps {
  api: ScopedPluginHostApi;
  client: CryptPadClient;
  connection: ConnectionState;
}

function FilesBrowser({ api, client, connection }: FilesBrowserProps): ReactNode {
  const t = api.i18n.t;
  const narrow = useNarrow();
  const [path, setPath] = useState('/');
  const [selected, setSelected] = useState(
  () => new Map() as Map<string, DriveEntry>,
);
  const [reloadKey, setReloadKey] = useState(0);
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const controllers = useRef(new Map() as Map<string, AbortController>);
  const pendingUploads = useRef<Set<string>>(new Set());
  const uploadQueue = useRef<Promise<unknown>>(Promise.resolve());

  const browser = useBrowser({ api, client, path, reloadKey, onError: connection.report });

  // The page of the account before is gone by then, so a toast says it, once.
  const told = useRef(false);
  const tellSwitched = (err: unknown): void => {
    if (!told.current) api.toast?.error(errorText(t, err));
    told.current = true;
  };

  const fail = (err: unknown): void => {
    if (err instanceof CpError && err.code === 'cancelled') return;
    if (isSwitched(err)) {
      tellSwitched(err);
      return;
    }
    connection.report(err);
    api.toast?.error(errorText(t, err));
  };

  const navigate = (p: string): void => {
    setPath(p);
    setSelected(new Map());
  };

  const update = (id: string, patch: Partial<UploadJob>): void =>
    setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));

  const runJob = async (job: UploadJob): Promise<void> => {
    const controller = new AbortController();
    controllers.current.set(job.id, controller);
    update(job.id, { state: 'running', error: null });
    try {
      await uploadInto(api, client, job.file, job.folder, job.file.name, {
        path: job.target,
        onPath: (target) => update(job.id, { target }),
        signal: controller.signal,
        onProgress: (loaded, total) => update(job.id, { loaded, total }),
      });
      update(job.id, { state: 'done', loaded: job.file.size });
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err instanceof CpError && err.code === 'cancelled') update(job.id, { state: 'paused' });
      else if (isSwitched(err)) tellSwitched(err);
      else {
        connection.report(err);
        update(job.id, { state: 'error', error: err });
      }
    } finally {
      controllers.current.delete(job.id);
    }
  };

  const enqueueUpload = (job: UploadJob): void => {
    if (pendingUploads.current.has(job.id) || controllers.current.has(job.id)) return;
    pendingUploads.current.add(job.id);
    uploadQueue.current = uploadQueue.current.catch(() => {}).then(() => {
      if (!pendingUploads.current.delete(job.id)) return;
      return runJob(job);
    });
  };

  const addFiles = (files: FileList | File[]): void => {
    const added: UploadJob[] = [...files].map((file) => ({
      id: `${Date.now()}-${Math.random()}`,
      file,
      folder: path,
      state: 'running',
      loaded: 0,
      total: file.size,
    }));
    setJobs((list) => [...list.filter((j) => j.state !== 'done'), ...added]);
    for (const job of added) enqueueUpload(job);
  };

  const run = async (kind: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(kind);
    try {
      await fn();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const newFolder = (): Promise<void> =>
    run('folder', async () => {
      const created = await createFolder(api, client, path);
      if (created) {
        browser.showView('files');
        navigate(created);
        setReloadKey((k) => k + 1);
      }
    });

  const share = async (entry: DriveEntry): Promise<void> => {
    await api.ui.openDialog?.({
      title: t('share.title', { name: entry.name }),
      slot: 'plugin-dialog',
      extraProps: { view: 'share', path: entry.path, name: entry.name, roPath: entry.roHref },
      width: 520,
    });
  };

  const showAccount = async (): Promise<void> => {
    await api.ui.openDialog?.({
      title: t('settings.title'),
      slot: 'plugin-dialog',
      extraProps: { view: 'account' },
      width: 520,
    });
    await connection.refresh();
  };

  const current = [...selected.values()][0] ?? null;
  const file = current && !current.isFolder ? current : null;

  let toolbar: ReactNode;
  if (file) {
    toolbar = h(
      Toolbar,
      null,
      h(ToolbarButton, {
        icon: 'x',
        label: t('files.clearSelection'),
        compact: true,
        onClick: () => setSelected(new Map()),
      }),
      h(Text, { weight: 'medium', truncate: true }, file.name),
      canDownload(file)
        ? h(ToolbarButton, {
            icon: 'download',
            label: t('files.download'),
            compact: narrow,
            busy: busy === 'download',
            disabled: Boolean(busy),
            onClick: () => void run('download', () => downloadToComputer(api, client, file)),
          })
        : null,
      h(ToolbarButton, {
        icon: 'share-2',
        label: t('files.share'),
        compact: narrow,
        disabled: Boolean(busy),
        onClick: () => void share(file),
      }),
      canDownload(file)
        ?
      h(ToolbarButton, {
        icon: 'paperclip',
        label: t('files.attachNew'),
        compact: narrow,
        busy: busy === 'attach',
        disabled: Boolean(busy),
        onClick: () => void run('attach', () => attachToNewMessage(api, client, file)),
      }): null,
      h(ToolbarButton, {
        icon: 'external-link',
        label: t('files.open'),
        compact: true,
        onClick: () => void api.ui.openExternalUrl(client.webUrl(file)),
      }),
      h(ToolbarSpacer, null),
    );
  } else if (narrow && searchOpen) {
    toolbar = h(
      Toolbar,
      null,
      ...browserBar({ api, browser, path, onNavigate: navigate, compact: true }).slice(1, 2),
      h(ToolbarButton, {
        icon: 'x',
        label: t('common.close'),
        compact: true,
        onClick: () => {
          browser.setQuery('');
          setSearchOpen(false);
        },
      }),
    );
  } else {
    const [crumbs, search, recent] = browserBar({
      api,
      browser,
      path,
      onNavigate: navigate,
      compact: true,
    });
    toolbar = h(
      Toolbar,
      null,
      crumbs,
      narrow
        ? h(ToolbarButton, {
            key: 'search',
            icon: 'search',
            label: t('browser.search'),
            compact: true,
            onClick: () => setSearchOpen(true),
          })
        : search,
      recent,
      h(ToolbarButton, {
        icon: 'upload',
        label: t('files.upload'),
        compact: narrow,
        onClick: () => inputRef.current?.click(),
      }),
      h(ToolbarButton, {
        icon: 'folder-plus',
        label: t('save.newFolder'),
        compact: true,
        busy: busy === 'folder',
        onClick: () => void newFolder(),
      }),
      narrow
        ? null
        : h(ToolbarButton, {
            icon: 'refresh',
            label: t('files.refresh'),
            compact: true,
            busy: browser.loading,
            onClick: browser.reload,
          }),
      h(ToolbarButton, {
        icon: 'external-link',
        label: t('files.openCryptPad'),
        compact: narrow,
        busy: busy === 'openCryptPad',
        disabled: busy === 'openCryptPad',
        onClick: () => void run('openCryptPad', () => openCryptpadSession()),
      }),
    );
  }

  const uploads = jobs.map((job) =>
    h(UploadRow, {
      key: job.id,
      api,
      job,
      onCancel: (j: UploadJob) => {
        if (pendingUploads.current.delete(j.id)) update(j.id, { state: 'paused' });
        else controllers.current.get(j.id)?.abort();
      },
      onResume: (j: UploadJob) => enqueueUpload(jobs.find((x) => x.id === j.id) ?? j),
      onDiscard: (j: UploadJob) => {
        pendingUploads.current.delete(j.id);
        setJobs((list) => list.filter((x) => x.id !== j.id));
      },
    }),
  );

  const empty = h(EmptyState, {
    icon: path === '/' ? 'upload' : 'folder-open',
    title: t('browser.empty'),
    description: t('files.uploadHint'),
    actions: [
      h(
        Button,
        { key: 'upload', size: 'sm', icon: 'upload', onClick: () => inputRef.current?.click() },
        t('files.upload'),
      ),
      h(
        Button,
        {
          key: 'folder',
          size: 'sm',
          variant: 'secondary',
          icon: 'folder-plus',
          onClick: () => void newFolder(),
        },
        t('save.newFolder'),
      ),
    ],
  });

  return h(
    'div',
    {
      onDragOver: (e: DragEvent<HTMLDivElement>) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      },
      onDragLeave: () => setDragging(false),
      onDrop: (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
      },
    },
    h(
      Page,
      { flush: true },
      h('input', {
        ref: inputRef,
        type: 'file',
        multiple: true,
        hidden: true,
        'aria-hidden': 'true',
        tabIndex: -1,
        'data-testid': 'cp-upload-input',
        onChange: (e: ChangeEvent<HTMLInputElement>) => {
          if (e.target.files?.length) addFiles(e.target.files);
          e.target.value = '';
        },
      }),
      toolbar,
      dragging ? h(Alert, { tone: 'info', icon: 'upload' }, t('files.uploadHint')) : null,
      h(BrowserList, {
        api,
        browser,
        mode: 'manage',
        selected,
        columns: true,
        empty,
        before: uploads.length ? uploads : null,
        onNavigate: navigate,
        onToggle: (entry) =>
          setSelected((prev) =>
            prev.has(entry.path) ? new Map() : new Map([[entry.path, entry]]),
          ),
      }),
    ),
  );
}