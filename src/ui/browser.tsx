// The CryptPad file browser shared by the file picker, the folder picker
// and the Files page: the listing state (folder, recent files, search) and
// the parts that show it, drawn with the app's UI kit like the Files app.

import {
  createElement as h,
  type DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Align,
  Breadcrumbs,
  EmptyState,
  ErrorState,
  List,
  ListRow,
  SearchInput,
  Skeleton,
  ToolbarButton,
} from '@plugin-host/ui';
import type { CryptPadClient } from '../lib/client.js';
import { errorText } from '../lib/errors.js';
import { formatDate, formatSize } from '../lib/format.js';
import { breadcrumb, parentPath } from '../lib/drive/paths.js';
import type { DriveEntry, PluginHostApi, TranslateFn } from '../lib/types.js';

const SEARCH_DELAY_MS = 350;
const DRAG_PATHS_MIME = 'application/x-cryptpad-paths';

export type BrowserView = 'files' | 'recent' | 'search';
export type BrowserMode = 'files' | 'folder' | 'manage';
export type ShareAccessMode = 'ro' | 'full';

export interface UseBrowserOptions {
  api: PluginHostApi;
  client: CryptPadClient;
  path: string;
  reloadKey?: number;
  onError?: (error: unknown) => void;
}

interface BrowserListingState {
  loading: boolean;
  entries: DriveEntry[];
  error: unknown;
}

export interface BrowserController extends BrowserListingState {
  view: BrowserView;
  query: string;
  searched: string;
  setQuery: (query: string) => void;
  showView: (next: BrowserView) => void;
  reload: () => void;
}

/**
 * The listing of one place: the folder at `path`, recent files, or search
 * results for what the user typed (searched once they stop typing).
 */
export function useBrowser({
  api,
  client,
  path,
  reloadKey = 0,
  onError,
}: UseBrowserOptions): BrowserController {
  const locale = api.i18n.getLocale?.();
  const [view, setView] = useState<BrowserView>('files');
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [state, setState] = useState<BrowserListingState>({
    loading: true,
    entries: [],
    error: null,
  });
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setView((v) => (v === 'search' ? 'files' : v));
      return undefined;
    }
    const timer = setTimeout(() => {
      setSearched(q);
      setView('search');
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // What is listed now: a refresh of the same place keeps its rows on screen.
  const shownKey = useRef('');
  useEffect(() => {
    const mine = ++seq.current;
    const key = `${view} ${view === 'search' ? searched : view === 'files' ? path : ''}`;
    const same = shownKey.current === key;
    shownKey.current = key;
    setState((s) => ({ loading: true, error: null, entries: same ? s.entries : [] }));

    const load =
      view === 'recent'
        ? client.recent({ limit: 50 })
        : view === 'search'
          ? client.search(searched, { limit: 100 })
          : client.list(path, locale);

    load.then(
      (entries) => {
        if (seq.current !== mine) return;
        setState({ loading: false, entries, error: null });
      },
      (error: unknown) => {
        if (seq.current !== mine) return;
        setState({ loading: false, entries: [], error });
        onErrorRef.current?.(error);
      },
    );
  }, [api, client, locale, path, reloadKey, retry, searched, view]);

  const showView = useCallback((next: BrowserView): void => {
    setView(next);
    if (next !== 'search') setQuery('');
  }, []);

  return {
    view,
    query,
    searched,
    ...state,
    setQuery,
    showView,
    reload: () => setRetry((n) => n + 1),
  };
}

/** The breadcrumb items for where the browser is. Ids starting with "#" are views. */
export function crumbItems(
  t: TranslateFn,
  browser: Pick<BrowserController, 'view' | 'searched'>,
  path: string,
): Array<{ id: string; label: string }> {
  if (browser.view === 'recent') {
    return [
      { id: '#files', label: t('browser.allFiles') },
      { id: '#recent', label: t('browser.recent') },
    ];
  }
  if (browser.view === 'search') {
    return [
      { id: '#files', label: t('browser.allFiles') },
      { id: '#search', label: t('browser.results', { query: browser.searched }) },
    ];
  }
  return breadcrumb(path).map((c) => ({ id: c.path, label: c.name || t('browser.home') }));
}

export interface BrowserBarOptions {
  api: PluginHostApi;
  browser: BrowserController;
  path: string;
  onNavigate: (path: string) => void;
  compact?: boolean;
  search?: boolean;
}

/** Breadcrumbs, search box and the Recent toggle, for a Toolbar or a dialog's top row. */
export function browserBar({
  api,
  browser,
  path,
  onNavigate,
  compact = false,
  search = true,
}: BrowserBarOptions): ReactNode[] {
  const t = api.i18n.t;
  const select = (id: string): void => {
    if (id === '#files') {
      browser.showView('files');
      return;
    }
    if (id.startsWith('#')) return;
    browser.showView('files');
    onNavigate(id);
  };
  return [
    h(Breadcrumbs, {
      key: 'crumbs',
      items: crumbItems(t, browser, path),
      onSelect: select,
      label: t('browser.location'),
    }),
    search
      ? h(SearchInput, {
          key: 'search',
          value: browser.query,
          onChange: browser.setQuery,
          placeholder: t('browser.searchPlaceholder'),
          label: t('browser.search'),
        })
      : null,
    h(ToolbarButton, {
      key: 'recent',
      icon: 'clock',
      label: t('browser.recent'),
      compact,
      active: browser.view === 'recent',
      onClick: () => browser.showView(browser.view === 'recent' ? 'files' : 'recent'),
    }),
  ];
}

export interface BrowserListProps {
  api: PluginHostApi;
  browser: BrowserController;
  mode: BrowserMode;
  selected?: Map<string, DriveEntry>;
  shareModes?: ReadonlyMap<string, ShareAccessMode>;
  onShareModeChange?: (entry: DriveEntry, mode: ShareAccessMode) => void;
  onNavigate: (path: string) => void;
  onToggle?: (entry: DriveEntry) => void;
  columns?: boolean;
  before?: ReactNode;
  empty?: ReactNode;
  onMoveEntries?: (entries: DriveEntry[], targetFolder: string) => void;
  canMoveToFolder?: (entries: DriveEntry[], targetFolder: string) => boolean;
}

function parseDraggedPaths(e: DragEvent): string[] {
  const raw = e.dataTransfer?.getData(DRAG_PATHS_MIME);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * The entries as Files app rows. mode: "files" (tick several files),
 * "folder" (only folders can be opened), "manage" (Files page: multi-select,
 * drag & drop move, delete). `selected` is a Map path -> entry. `columns` adds
 * the Files app's column header and the modified date.
 */
export function BrowserList({
  api,
  browser,
  mode,
  selected,
  shareModes,
  onShareModeChange,
  onNavigate,
  onToggle,
  columns = false,
  before = null,
  empty = null,
  onMoveEntries,
  canMoveToFolder,
}: BrowserListProps): ReactNode {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const flat = browser.view !== 'files';
  const shown =
    mode === 'folder' && flat ? browser.entries.filter((e) => e.isFolder) : browser.entries;
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const byPath = new Map<string, DriveEntry>(shown.map((e) => [e.path, e]));
  if (selected) {
    for (const [k, v] of selected) {
      if (!byPath.has(k)) byPath.set(k, v);
    }
  }

  let body: ReactNode;
  if (browser.loading && shown.length === 0) {
    body = h(Skeleton, { lines: 6, label: t('browser.loading') });
  } else if (browser.error) {
    body = h(ErrorState, {
      compact: !columns,
      title: t('browser.failed'),
      description: errorText(t, browser.error),
      onRetry: browser.reload,
      retryLabel: t('browser.retry'),
    });
  } else if (shown.length === 0) {
    body =
      browser.view === 'search'
        ? h(EmptyState, { icon: 'search', compact: !columns, title: t('browser.noResults') })
        : browser.view === 'recent'
          ? h(EmptyState, { icon: 'clock', compact: !columns, title: t('browser.noRecent') })
          : (empty ??
            h(EmptyState, { icon: 'folder-open', compact: !columns, title: t('browser.empty') }));
  } else {
    body = shown.map((entry) => {
      const isSelected = selected?.has(entry.path) ?? false;
      const pickable = entry.isFolder || mode !== 'folder';
      const size = entry.size ? formatSize(entry.size, locale) : '';
      const meta = columns
        ? [size, formatDate(entry.modified, locale)]
        : size
          ? [size]
          : undefined;
      const parent = parentPath(entry.path);
      const where = flat ? (parent === '/' ? t('browser.home') : parent) : undefined;
      // The Files page acts on folders too; the file picker only ticks files.
      const tickable = mode === 'manage' || (mode === 'files' && !entry.isFolder);
      const hasRoLink = !entry.isFolder && entry.roHref !== undefined;
      const shareMode: ShareAccessMode = shareModes?.get(entry.path) ?? 'ro';
      const isDropOver = mode === 'manage' && entry.isFolder && dropTarget === entry.path;

      const dragEntries =
        mode === 'manage'
          ? isSelected && selected && selected.size > 0
            ? [...selected.values()]
            : [entry]
          : [];

      const shareSelect =
        mode === 'files' && hasRoLink && onShareModeChange
          ? h(
              'select',
              {
                key: 'share-mode',
                'aria-label': t('share.accessMode', { name: entry.name }),
                value: shareMode,
                onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
                onChange: (e: { target: { value: string } }) =>
                  onShareModeChange(entry, e.target.value === 'full' ? 'full' : 'ro'),
              },
              h('option', { value: 'ro' }, t('share.ro')),
              h('option', { value: 'full' }, t('share.full')),
            )
          : null;

      return h(
        'div',
        {
          key: entry.path,
          draggable: mode === 'manage',
          style: isDropOver
            ? {
                outline: '1px dashed var(--accent, #3b82f6)',
                background: 'var(--accent-soft, rgba(59,130,246,0.12))',
                borderRadius: '4px',
              }
            : undefined,
          onDragStart:
            mode === 'manage'
              ? (e: DragEvent<HTMLDivElement>) => {
                  const paths = dragEntries.map((x) => x.path);
                  e.dataTransfer?.setData(DRAG_PATHS_MIME, JSON.stringify(paths));
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }
              : undefined,
          onDragOver:
            mode === 'manage' && entry.isFolder && onMoveEntries
              ? (e: DragEvent<HTMLDivElement>) => {
                  if (!e.dataTransfer?.types?.includes(DRAG_PATHS_MIME)) return;
                  if (canMoveToFolder && !canMoveToFolder(dragEntries, entry.path)) return;
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  if (dropTarget !== entry.path) setDropTarget(entry.path);
                }
              : undefined,
          onDragLeave: () => {
            if (dropTarget === entry.path) setDropTarget(null);
          },
          onDrop:
            mode === 'manage' && entry.isFolder && onMoveEntries
              ? (e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  setDropTarget(null);
                  const paths = parseDraggedPaths(e);
                  const moving = paths
                    .map((p) => byPath.get(p))
                    .filter((x): x is DriveEntry => Boolean(x));
                  const effective = moving.length ? moving : dragEntries;
                  if (effective.length) onMoveEntries(effective, entry.path);
                }
              : undefined,
        },
        h(ListRow, {
          title: entry.name,
          subtitle:
            where || shareSelect
              ? h(
                  'span',
                  { style: { display: 'inline-flex', gap: '0.5rem', alignItems: 'center' } },
                  where,
                  shareSelect,
                )
              : undefined,
          fileName: entry.name,
          folder: entry.isFolder,
          meta,
          selected: isSelected,
          disabled: !pickable,
          checked: tickable ? isSelected : undefined,
          onCheck: tickable ? () => onToggle?.(entry) : undefined,
          onClick: () => {
            if (entry.isFolder) {
              browser.showView('files');
              onNavigate(entry.path);
              return;
            }
            if (mode !== 'folder') onToggle?.(entry);
          },
        }),
      );
    });
  }

  const hasRows = !browser.error && shown.length > 0;
  const cols =
    columns && (hasRows || before)
      ? [
          { label: t('files.name') },
          { label: t('files.size'), align: 'end' as Align },
          { label: t('files.modified'), align: 'end' as Align, hideNarrow: true },
        ]
      : undefined;
  return h(List, { label: t('browser.location'), columns: cols }, before, body);
}