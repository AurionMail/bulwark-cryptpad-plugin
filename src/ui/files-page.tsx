// The CryptPad page (api.ui.setPages, slot "app-page"), laid out like the
// Files app: a toolbar with the path, search and actions, the files below.
// Upload, download, share, rename, move, trash, restore, delete, and attach a
// file to a new message.

import {
  createElement as h,
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Button,
  EmptyState,
  List,
  ListRow,
  Page,
  ProgressBar,
  RowAction,
  Skeleton,
  Stack,
  Text,
  Toolbar,
  ToolbarButton,
  ToolbarSpacer,
  useSlotProps,
} from '@plugin-host/ui';
import {
  canMoveEntry,
  createClient,
  type CryptPadClient,
  normalizeFolderPath,
  type TrashEntry,
} from '../lib/client.js';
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
import { FolderTree, TRASH_PATH } from './components/tree.js';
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

function useWindowHeight() {
  const [height, setHeight] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight : 0
  );

  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return height;
}

function FilesBrowser({ api, client, connection }: FilesBrowserProps): ReactNode {
  const t = api.i18n.t;
  const narrow = useNarrow();
  const [path, setPath] = useState('/');
  const [selected, setSelected] = useState(() => new Map<string, DriveEntry>());
  type FolderMap = Map<string, DriveEntry>;
  const [knownFolders, setKnownFolders] = useState<FolderMap>(() => new Map());
  const [treeOpen, setTreeOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  // null while loading.
  const [trash, setTrash] = useState<TrashEntry[] | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const pendingUploads = useRef<Set<string>>(new Set());
  const uploadQueue = useRef<Promise<unknown>>(Promise.resolve());
  const screenHeight = useWindowHeight();

  const browser = useBrowser({ api, client, path, reloadKey, onError: connection.report });

  useEffect(() => {
    const folders = browser.entries.filter((e) => e.isFolder);
    if (!folders.length) return;
    setKnownFolders((prev) => {
      const next = new Map(prev);
      for (const folder of folders) {
        next.set(normalizeFolderPath(folder.path), folder);
      }
      return next;
    });
  }, [browser.entries]);


useEffect(() => {
  let cancelled = false;
  (async () => {
    try {
      const all = await client.listFolders(); // ou via getSession / drive()
      if (cancelled || !all) return;
      // Replace, so that moved, renamed or removed folders leave the tree.
      setKnownFolders(new Map(all.map((f) => [normalizeFolderPath(f.path), f])));
    } catch {
      /* garde knownFolders existant en cas d'erreur ponctuelle */
    }
  })();
  return () => {
    cancelled = true;
  };
}, [client, reloadKey]);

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
    setTrashOpen(false);
    setPath(normalizeFolderPath(p));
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

  useEffect(() => {
    if (!trashOpen) return undefined;
    let cancelled = false;
    client.listTrash(api.i18n.getLocale?.()).then(
      (items) => {
        if (!cancelled) setTrash(items);
      },
      (err: unknown) => {
        if (cancelled) return;
        setTrash([]);
        fail(err);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client, trashOpen, reloadKey]);

  const openTrash = (): void => {
    setTrash(null);
    setSelected(new Map());
    setTrashOpen(true);
    setReloadKey((k) => k + 1);
  };

  /** One change to the drive: the selection and listings are stale afterwards, even on failure. */
  const change = (kind: string, fn: () => Promise<void>): Promise<void> =>
    run(kind, async () => {
      try {
        await fn();
      } finally {
        setSelected(new Map());
        setReloadKey((k) => k + 1);
      }
    });

  const handleMove = async (entries: DriveEntry[], targetFolder: string): Promise<void> => {
    const dest = normalizeFolderPath(targetFolder);
    await change('move', async () => {
      const count = await client.moveMany(entries, dest);
      api.toast?.info?.(t('files.movedCount', { count, folder: dest }));
    });
  };

  // The host draws the dialogs: window.prompt and window.confirm are ignored in
  // the plugin's sandboxed frame.
  const askText = async (
    title: string,
    message: string,
    placeholder: string,
    confirmLabel: string,
  ): Promise<string> => {
    const answer = await api.ui.prompt({
      title,
      message,
      confirmLabel,
      cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: title, placeholder, required: true }],
    });
    return answer?.name?.trim() ?? '';
  };

  const promptMove = async (entries: DriveEntry[]): Promise<void> => {
    if (!entries.length) return;
    try {
      const folder = await askText(
        t('files.move'),
        t('files.movePrompt', { count: entries.length }),
        path,
        t('files.move'),
      );
      if (folder) await handleMove(entries, folder);
    } catch (err) {
      fail(err);
    }
  };

  const promptRename = async (entry: DriveEntry): Promise<void> => {
    await run('rename', async () => {
      const currentName = await client.editableName(entry);
      const name = await askText(
        t('files.rename'),
        t('files.renameCurrent', { name: currentName }),
        currentName,
        t('files.rename'),
      );
      if (!name || name === currentName) return;
      await client.rename(entry, name);
      setSelected(new Map());
      setReloadKey((k) => k + 1);
    });
  };

  const handleTrash = async (entries: DriveEntry[]): Promise<void> => {
    if (!entries.length) return;
    await change('trash', async () => {
      await client.trashMany(entries);
      api.toast?.info?.(t('files.trashedCount', { count: entries.length }));
    });
  };

  const trashPaths = (paths: string[]): void => {
    const listed = new Map(
      [...knownFolders.values(), ...browser.entries, ...selected.values()].map((e) => [e.path, e]),
    );
    void handleTrash(
      paths.map((p) => listed.get(p)).filter((e): e is DriveEntry => Boolean(e)),
    );
  };

  const handleRestore = async (entries: TrashEntry[]): Promise<void> => {
    await change('restore', async () => {
      const { restored, errors } = await client.restoreMany(entries);
      if (restored) api.toast?.info?.(t('files.restoredCount', { count: restored }));
      errors.forEach(fail);
    });
  };

  const handleDelete = async (entries: DriveEntry[]): Promise<void> => {
    if (!entries.length) return;
    let ok = false;
    try {
      ok = await api.ui.confirm({
        title: t('files.deleteForever'),
        message: t('files.confirmDelete', { count: entries.length }),
        confirmLabel: t('files.deleteForever'),
        cancelLabel: t('common.cancel'),
        danger: true,
      });
    } catch (err) {
      fail(err);
    }
    if (!ok) return;

    await change('delete', async () => {
      if (trashOpen) await client.deleteTrash(entries as TrashEntry[]);
      else await client.removeMany(entries);
      api.toast?.info?.(t('files.deletedCount', { count: entries.length }));
    });
  };

  const toggle = (entry: DriveEntry): void =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(entry.path)) next.delete(entry.path);
      else next.set(entry.path, entry);
      return next;
    });

  const selectedEntries = useMemo(() => [...selected.values()], [selected]);
  const current = selectedEntries[0] ?? null;
  const file = selectedEntries.length === 1 && current && !current.isFolder ? current : null;

  const deleteButton = h(ToolbarButton, {
    icon: 'x',
    label: t('files.deleteForever'),
    compact: narrow,
    busy: busy === 'delete',
    disabled: Boolean(busy),
    onClick: () => void handleDelete(selectedEntries),
  });

  let toolbar: ReactNode;
  if (trashOpen) {
    toolbar = h(
      Toolbar,
      null,
      narrow
        ? h(ToolbarButton, {
            icon: 'folder-tree',
            label: t('browser.folders'),
            compact: true,
            active: treeOpen,
            onClick: () => setTreeOpen((v) => !v),
          })
        : null,
      h(
        Text,
        { weight: 'medium', truncate: true },
        selectedEntries.length
          ? t('files.selectedCount', { count: selectedEntries.length })
          : t('files.trash'),
      ),
      selectedEntries.length
        ? [
            h(ToolbarButton, {
              key: 'clear',
              icon: 'x',
              label: t('files.clearSelection'),
              compact: true,
              onClick: () => setSelected(new Map()),
            }),
            h(ToolbarButton, {
              key: 'restore',
              icon: 'arrow-back-up',
              label: t('files.restore'),
              compact: narrow,
              busy: busy === 'restore',
              disabled: Boolean(busy),
              onClick: () => void handleRestore(selectedEntries as TrashEntry[]),
            }),
            h('span', { key: 'delete' }, deleteButton),
          ]
        : null,
      h(ToolbarSpacer, null),
      h(ToolbarButton, {
        icon: 'refresh',
        label: t('files.refresh'),
        compact: true,
        onClick: () => setReloadKey((k) => k + 1),
      }),
    );
  } else if (selectedEntries.length > 0) {
    toolbar = h(
      Toolbar,
      null,
      h(ToolbarButton, {
        icon: 'x',
        label: t('files.clearSelection'),
        compact: true,
        onClick: () => setSelected(new Map()),
      }),
      h(
        Text,
        { weight: 'medium', truncate: true },
        file ? file.name : t('files.selectedCount', { count: selectedEntries.length }),
      ),
      h(ToolbarButton, {
        icon: 'folder',
        label: t('files.move'),
        compact: narrow,
        busy: busy === 'move',
        disabled: Boolean(busy),
        onClick: () => void promptMove(selectedEntries),
      }),
      selectedEntries.length === 1 && current
        ? h(ToolbarButton, {
            icon: 'pencil',
            label: t('files.rename'),
            compact: narrow,
            busy: busy === 'rename',
            disabled: Boolean(busy),
            onClick: () => void promptRename(current),
          })
        : null,
      h(ToolbarButton, {
        icon: 'trash',
        label: t('files.moveToTrash'),
        compact: narrow,
        busy: busy === 'trash',
        disabled: Boolean(busy),
        onClick: () => void handleTrash(selectedEntries),
      }),
      deleteButton,
      file && canDownload(file)
        ? h(ToolbarButton, {
            icon: 'download',
            label: t('files.download'),
            compact: narrow,
            busy: busy === 'download',
            disabled: Boolean(busy),
            onClick: () => void run('download', () => downloadToComputer(api, client, file)),
          })
        : null,
      file
        ? h(ToolbarButton, {
            icon: 'share-2',
            label: t('files.share'),
            compact: narrow,
            disabled: Boolean(busy),
            onClick: () => void share(file),
          })
        : null,
      file && canDownload(file)
        ? h(ToolbarButton, {
            icon: 'paperclip',
            label: t('files.attachNew'),
            compact: narrow,
            busy: busy === 'attach',
            disabled: Boolean(busy),
            onClick: () => void run('attach', () => attachToNewMessage(api, client, file)),
          })
        : null,
      file
        ? h(ToolbarButton, {
            icon: 'external-link',
            label: t('files.open'),
            compact: true,
            onClick: () => void api.ui.openExternalUrl(client.webUrl(file)),
          })
        : null,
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
      narrow
        ? h(ToolbarButton, {
            key: 'tree',
            icon: 'folder-tree',
            label: t('browser.folders'),
            compact: true,
            active: treeOpen,
            onClick: () => setTreeOpen((v) => !v),
          })
        : null,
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

  const trashList =
    trash === null
      ? h(Skeleton, { lines: 6, label: t('browser.loading') })
      : trash.length === 0
        ? h(EmptyState, { icon: 'trash', title: t('files.trashEmpty') })
        : h(
            List,
            { label: t('files.trash') },
            trash.map((entry) =>
              h(ListRow, {
                key: entry.path,
                title: entry.name,
                fileName: entry.name,
                folder: entry.isFolder,
                subtitle: [t('browser.home'), ...entry.originalKeys.slice(1)].join(' / '),
                selected: selected.has(entry.path),
                checked: selected.has(entry.path),
                onCheck: () => toggle(entry),
                onClick: () => toggle(entry),
              }),
            ),
          );

  return h(
    'div',
    {
      onDragOver: (e: DragEvent<HTMLDivElement>) => {
        if (!trashOpen && e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      },
      onDragLeave: () => setDragging(false),
      onDrop: (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragging(false);
        if (!trashOpen && e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
      },
      style: {
            height: `${window.top?.innerHeight || 0}px`,// here we replace minHeight by height : screen height in px.
          },
    },
    h(
      'div',
      { style: { height: `${window.top?.innerHeight || 0}px`, overflowY: 'scroll' } },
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
      h(
        'div',
        {
          style: {
            display: 'flex',
            flex: 1,
            minHeight: 0,
            alignItems: 'stretch',
            height: `${(window.top?.innerHeight || 0) - 57}px`, // toolbar height
          },
        },
        !narrow || treeOpen
          ? h(FolderTree, {
              api,
              entries: [...knownFolders.values()],
              currentPath: trashOpen ? TRASH_PATH : path,
              selectedEntries: trashOpen ? [] : selectedEntries,
              onSelectTrash: () => {
                openTrash();
                if (narrow) setTreeOpen(false);
              },
              onTrashPaths: trashPaths,
              busy: Boolean(busy),
              onSelectFolder: (target: string) => {
                browser.showView('files');
                navigate(target);
                if (narrow) setTreeOpen(false);
              },
              onDropEntries: (entries: DriveEntry[], target: string) =>
                void handleMove(entries, target),
            })
          : null,
        h(
          'div',
          { style: { flex: 1, minWidth: 0, overflowY: 'scroll', } },// minHeight: "100dvh"
          trashOpen
            ? trashList
            : h(BrowserList, {
              api,
              browser,
              mode: 'manage',
              selected,
              columns: true,
              empty,
              before: uploads.length ? uploads : null,
              onNavigate: navigate,
              canMoveToFolder: (entries, dest) => entries.some((e) => canMoveEntry(e, dest)),
              onMoveEntries: (entries, dest) => void handleMove(entries, dest),
  onToggle: toggle,
              }),
        ),
      ),
    ),
  );
}