import {
  createElement as h,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useMemo,
  useState,
} from 'react';
import { Icon } from '@plugin-host/ui';
import type { DriveEntry, PluginHostApi } from '../../lib/types.js';
import { canMoveEntry, normalizeFolderPath } from '../../lib/client.js';
import { FolderIcon, FolderOpenIcon } from './icons/folder.js';
import { ChevronDownIcon, ChevronRightIcon } from './icons/chevron.js';

export interface FolderNode {
  path: string;
  name: string;
  children: FolderNode[];
}

export interface FolderTreeProps {
  api: PluginHostApi;
  entries: DriveEntry[];
  currentPath: string;
  selectedEntries: DriveEntry[];
  onSelectFolder: (path: string) => void;
  onDropEntries: (entries: DriveEntry[], targetFolder: string) => void;
  onSelectTrash: () => void;
  /** Rows dropped on the trash, as the dragged drive paths. */
  onTrashPaths: (paths: string[]) => void;
  busy?: boolean;
}

const STYLES = {
  nav: {
    width: '240px',
    minWidth: '200px',
    maxWidth: '300px',
    flex: '0 0 auto',
    minHeight: 0,
    overflowY: 'auto',
    borderRight: '1px solid var(--color-border, rgba(128, 128, 128, 0.2))',
    userSelect: 'none',
    paddingBottom: '8px',
    backgroundColor : "var(--color-secondary)"
  } satisfies CSSProperties,

  sectionDivider: {
    position: 'relative',
    marginTop: '8px',
    paddingTop: '1px',
  } satisfies CSSProperties,

  dividerLine: {
    position: 'absolute',
    left: '8px',
    right: '8px',
    top: 0,
    height: '1px',
    backgroundColor: 'var(--color-border, rgba(128, 128, 128, 0.25))',
  } satisfies CSSProperties,

  sectionHeading: {
    display: 'flex',
    alignItems: 'center',
    padding: '10px 8px 4px',
    borderRadius: '6px',
    transition: 'background-color 150ms ease',
  } satisfies CSSProperties,

  sectionButton: {
    display: 'flex',
    flex: 1,
    minWidth: 0,
    minHeight: '20px',
    alignItems: 'center',
    textAlign: 'start',
    padding: 0,
    border: 'none',
    background: 'transparent',
    borderRadius: '4px',
    cursor: 'pointer',
    color: 'var(--muted-foreground, rgba(128, 128, 128, 0.9))',
  } satisfies CSSProperties,

  sectionTitle: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    fontWeight: 600,
    marginInlineStart: '6px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: 'var(--muted-foreground, rgba(128, 128, 128, 0.9))',
  } satisfies CSSProperties,

  row: {
    display: 'flex',
    alignItems: 'center',
    fontSize: '0.8125rem',
    lineHeight: '1.25rem',
    margin: '1px 8px',
    paddingRight: '8px',
    paddingBlock: 'var(--density-sidebar-py, 6px)',
    borderRadius: '8px',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'background-color 150ms ease, color 150ms ease',
  } satisfies CSSProperties,

  expandSlot: {
    display: 'flex',
    height: '20px',
    alignItems: 'center',
    flexShrink: 0,
    marginRight: "6px"
  } satisfies CSSProperties,

  expandToggle: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '16px',
    height: '16px',
    margin: '-2px',
    padding: 0,
    border: 'none',
    borderRadius: '4px',
    background: 'transparent',
    color: 'var(--muted-foreground, rgba(128, 128, 128, 0.85))',
    cursor: 'pointer',
    transition: 'background-color 150ms ease',
  } satisfies CSSProperties,

  expandSpacer: {
    width: '10px',
    flexShrink: 0,
  } satisfies CSSProperties,

  rowButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
    flex: 1,
    padding: 0,
    border: 'none',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
  } satisfies CSSProperties,

  iconWrap: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    width: '16px',
    height: '16px',
  } satisfies CSSProperties,

  label: {
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } satisfies CSSProperties,
};

export const TRASH_PATH = '/__trash__';
/** Construit un arbre de dossiers à partir des entrées connues (cache + listing courant). */
export function buildFolderTree(entries: DriveEntry[], homeLabel: string): FolderNode {
  const root: FolderNode = { path: '/', name: homeLabel, children: [] };
  const map = new Map<string, FolderNode>([['/', root]]);

  const folders = entries
    .filter((e) => e.isFolder)
    .map((e) => normalizeFolderPath(e.path))
    .sort((a, b) => a.localeCompare(b));

  for (const folderPath of folders) {
    const parts = folderPath.split('/').filter(Boolean);
    let acc = '';
    let parent = root;
    for (const part of parts) {
      acc += `/${part}`;
      let node = map.get(acc);
      if (!node) {
        node = { path: acc, name: part, children: [] };
        map.set(acc, node);
        parent.children.push(node);
      }
      parent = node;
    }
  }

  return root;
}

export function FolderTree({
  api,
  entries,
  currentPath,
  selectedEntries,
  onSelectFolder,
  onDropEntries,
  onSelectTrash,
  onTrashPaths,
  busy = false,
}: FolderTreeProps): ReactNode {
  const t = api.i18n.t;
  const activePath = normalizeFolderPath(currentPath);

  const [mainOpen, setMainOpen] = useState(true);
  const [ownOpen, setOwnOpen] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['/']));
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const root = useMemo(
    () => buildFolderTree(entries, t('browser.home')),
    [entries, t],
  );

  const toggleExpand = (folderPath: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const canAcceptDrop = (folderPath: string): boolean => {
    if (folderPath === TRASH_PATH) return false;
    if (busy || selectedEntries.length === 0) return false;
    return selectedEntries.some((entry) => canMoveEntry(entry, folderPath));
  };

  const parseDraggedPaths = (e: DragEvent): string[] => {
    const raw = e.dataTransfer?.getData('application/x-cryptpad-paths');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };

  const getRowStyle = (depth: number, isActive: boolean, isHovered: boolean, isDropOver: boolean, disabled = false): CSSProperties => ({
    ...STYLES.row,
    backgroundColor: isDropOver
      ? 'color-mix(in srgb, var(--color-primary, #3b82f6) 24%, transparent)'
      : isActive
        ? 'color-mix(in srgb, var(--color-primary, #3b82f6) 12%, transparent)'
        : isHovered && !disabled
          ? 'var(--pane-hover, rgba(128, 128, 128, 0.08))'
          : 'transparent',
    color: isActive
      ? 'var(--foreground, inherit)'
      : 'color-mix(in srgb, var(--foreground, currentColor) 85%, transparent)',
    fontWeight: isActive ? 600 : 400,
    opacity: disabled ? 0.6 : 1,
    cursor: disabled ? 'default' : 'pointer',
   // outline: isDropOver ? '1px dashed var(--color-primary, #3b82f6)' : 'none',
    paddingLeft: `${depth * 12 + 4}px`,
  });

  const renderSystemRow = (opts: {
    key: string;
    path: string;
    label: string;
    icon: string;
    disabled?: boolean;
    droppable?: boolean;
  }): ReactNode => {
    const isActive = !opts.disabled && activePath === opts.path;
    const isHovered = hoveredPath === opts.path;
    const isDropOver = dropTarget === opts.path;

    return h(
      'div',
      {
        key: opts.key,
        role: 'treeitem',
        'aria-selected': isActive,
        'aria-disabled': opts.disabled || undefined,
        style: getRowStyle(0, isActive, isHovered, isDropOver, opts.disabled),
        onMouseEnter: () => setHoveredPath(opts.path),
        onMouseLeave: () => {
          if (hoveredPath === opts.path) setHoveredPath(null);
        },
        onDragOver: opts.droppable
          ? (e: DragEvent<HTMLDivElement>) => {
              if (!e.dataTransfer?.types?.includes('application/x-cryptpad-paths')) return;
              if (opts.path === TRASH_PATH ? busy : !canAcceptDrop(opts.path)) return;
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
              if (dropTarget !== opts.path) setDropTarget(opts.path);
            }
          : undefined,
        onDragLeave: opts.droppable
          ? () => {
              if (dropTarget === opts.path) setDropTarget(null);
            }
          : undefined,
        onDrop: opts.droppable
          ? (e: DragEvent<HTMLDivElement>) => {
              e.preventDefault();
              setDropTarget(null);
              if (opts.path === TRASH_PATH) {
                onTrashPaths(parseDraggedPaths(e));
                return;
              }
              const draggedPaths = new Set(parseDraggedPaths(e));
              const moving = selectedEntries.filter((entry) => draggedPaths.has(entry.path));
              const effective = moving.length ? moving : selectedEntries;
              if (effective.length) onDropEntries(effective, opts.path);
            }
          : undefined,
        onClick: () => {
          if (opts.disabled) return;
          if (opts.path === TRASH_PATH) onSelectTrash();
          else onSelectFolder(opts.path);
        },
      },
      h(
        'div',
        { style: { ...STYLES.expandSlot, paddingInlineStart: '0px' } },
        h('div', { style: STYLES.expandSpacer, 'aria-hidden': 'true' }),
      ),
      h(
        'button',
        {
          type: 'button',
          tabIndex: -1,
          'aria-current': isActive ? 'page' : undefined,
          disabled: opts.disabled,
          style: {
            ...STYLES.rowButton,
            cursor: opts.disabled ? 'default' : 'pointer',
          },
        },
        h(
          'span',
          { style: STYLES.iconWrap },
          h(Icon, { name: opts.icon, className : "flex-1", size: "md" }),
        ),
        h('span', { style: STYLES.label, title: opts.label }, opts.label),
      ),
    );
  };

  const renderNode = (node: FolderNode, depth: number): ReactNode => {
    const isActive = activePath === node.path;
    const isHovered = hoveredPath === node.path;
    const isExpanded = expanded.has(node.path) || activePath.startsWith(`${node.path}/`);
    const isDropOver = dropTarget === node.path;
    const hasChildren = node.children.length > 0;

    return h(
      'div',
      { key: node.path },
      h(
        'div',
        {
          role: 'treeitem',
          'aria-selected': isActive,
          'aria-expanded': hasChildren ? isExpanded : undefined,
          style: getRowStyle(depth, isActive, isHovered, isDropOver),
          onMouseEnter: () => setHoveredPath(node.path),
          onMouseLeave: () => {
            if (hoveredPath === node.path) setHoveredPath(null);
          },
          onDragOver: (e: DragEvent<HTMLDivElement>) => {
            if (!e.dataTransfer?.types?.includes('application/x-cryptpad-paths')) return;
            if (!canAcceptDrop(node.path)) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            if (dropTarget !== node.path) setDropTarget(node.path);
          },
          onDragLeave: () => {
            if (dropTarget === node.path) setDropTarget(null);
          },
          onDrop: (e: DragEvent<HTMLDivElement>) => {
            e.preventDefault();
            setDropTarget(null);
            const draggedPaths = new Set(parseDraggedPaths(e));
            const moving = selectedEntries.filter((entry) => draggedPaths.has(entry.path));
            const effective = moving.length ? moving : selectedEntries;
            if (effective.length) onDropEntries(effective, node.path);
          },
          onClick: () => {
            onSelectFolder(node.path);
            if (hasChildren) {
              setExpanded((prev) => new Set(prev).add(node.path));
            }
          },
        },
        h(
          'div',
          { style: STYLES.expandSlot },
          hasChildren
            ? h(
                'button',
                {
                  type: 'button',
                  'aria-label': t('browser.toggleFolder', { name: node.name }),
                  'aria-expanded': isExpanded,
                  style: STYLES.expandToggle,
                  onClick: (e: { stopPropagation: () => void }) => {
                    e.stopPropagation();
                    toggleExpand(node.path);
                  },
                },
                isExpanded ? h(ChevronDownIcon) : h(ChevronRightIcon)
              )
            : h('div', { style: STYLES.expandSpacer, 'aria-hidden': 'true' }),
        ),
        h(
          'button',
          {
            type: 'button',
            tabIndex: -1,
            'aria-current': isActive ? 'page' : undefined,
            style: STYLES.rowButton,
          },
          h(
            'span',
            { style: STYLES.iconWrap },
            isExpanded ? h(FolderOpenIcon, ) : h(FolderIcon, ),
          ),
          h('span', { style: STYLES.label, title: node.name }, node.name),
        ),
      ),
      isExpanded
        ? node.children.map((child) => renderNode(child, depth + 1))
        : null,
    );
  };

  return h(
    'nav',
    {
      role: 'tree',
      'aria-label': t('browser.folders'),
      style: STYLES.nav,
    },
    // Section principale : Accueil + Corbeille
    h(
      'div',
      null,
      h(
        'div',
        { style: STYLES.sectionHeading },
        h(
          'button',
          {
            type: 'button',
            'aria-expanded': mainOpen,
            style: STYLES.sectionButton,
            onClick: () => setMainOpen((v) => !v),
          },
          mainOpen ? h(ChevronDownIcon, {className: 'h-5'} ) : h(ChevronRightIcon, {className: 'h-5'} ),
          h('span', { style: STYLES.sectionTitle }, t('browser.folders')),
        ),
      ),
      mainOpen
        ? [
            renderSystemRow({
              key: 'home',
              path: '/',
              label: t('browser.home'),
              icon: 'folder',
              droppable: true,
            }),
            renderSystemRow({
              key: 'trash',
              path: TRASH_PATH,
              label: t('files.trash') || 'Trash',
              icon: 'trash',
              droppable: true,
            }),
          ]
        : null,
    ),
    // Section "Vos dossiers"
    h(
      'div',
      { style: STYLES.sectionDivider },
      h('div', { style: STYLES.dividerLine, 'aria-hidden': 'true' }),
      h(
        'div',
        { style: STYLES.sectionHeading },
        h(
          'button',
          {
            type: 'button',
            'aria-expanded': ownOpen,
            style: STYLES.sectionButton,
            onClick: () => setOwnOpen((v) => !v),
          },
          ownOpen ? h(ChevronDownIcon, {className: 'h-5'} ) : h(ChevronRightIcon, {className: 'h-5'} ),
          h('span', { style: STYLES.sectionTitle }, t('browser.yourFolders') || 'Your folders'),
        ),
      ),
      ownOpen
        ? root.children.map((child) => renderNode(child, 0))
        : null,
    ),
  );
}