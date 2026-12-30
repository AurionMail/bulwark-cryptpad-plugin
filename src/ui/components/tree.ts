import {
  createElement as h,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useMemo,
  useState,
} from 'react';
import { Icon, Text } from '@plugin-host/ui';
import type { DriveEntry, PluginHostApi } from '../../lib/types.js';
import { canMoveEntry, normalizeFolderPath } from '../../lib/client.js';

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
  busy?: boolean;
}

const STYLES = {
  aside: {
    width: '240px',
    minWidth: '200px',
    maxWidth: '300px',
    height: '100%',
    borderRight: '1px solid var(--border, rgba(128, 128, 128, 0.2))',
    overflowY: 'auto',
    flexShrink: 0,
    userSelect: 'none',
    paddingBottom: '0.5rem',
  } satisfies CSSProperties,
  sectionHeader: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '0.375rem',
    margin: '0.5rem 0.5rem 0.25rem',
    padding: '0.625rem 0.5rem 0.25rem',
    borderTop: '1px solid var(--border, rgba(128, 128, 128, 0.18))',
    borderRadius: '6px',
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--muted-foreground, rgba(128, 128, 128, 0.95))',
  } satisfies CSSProperties,
  row: {
    display: 'flex',
    alignItems: 'center',
    minHeight: '34px',
    margin: '1px 0.5rem',
    paddingRight: '0.5rem',
    paddingBlock: 'var(--density-sidebar-py, 4px)',
    borderRadius: '8px',
    fontSize: '0.8125rem',
    lineHeight: 1.35,
    cursor: 'pointer',
    transition: 'background-color 150ms ease, color 150ms ease',
  } satisfies CSSProperties,
  expandSlot: {
    display: 'flex',
    alignItems: 'center',
    height: '20px',
    flexShrink: 0,
  } satisfies CSSProperties,
  expandBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '24px',
    height: '24px',
    margin: '-2px',
    padding: 0,
    border: 'none',
    borderRadius: '6px',
    background: 'transparent',
    color: 'var(--muted-foreground, rgba(128, 128, 128, 0.9))',
    cursor: 'pointer',
    flexShrink: 0,
  } satisfies CSSProperties,
  spacer: {
    width: '20px',
    height: '20px',
    flexShrink: 0,
  } satisfies CSSProperties,
  labelButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    flex: 1,
    minWidth: 0,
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
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '16px',
    height: '16px',
    flexShrink: 0,
  } satisfies CSSProperties,
};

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
  busy = false,
}: FolderTreeProps): ReactNode {
  const t = api.i18n.t;
  const activePath = normalizeFolderPath(currentPath);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['/']));
  const [sectionOpen, setSectionOpen] = useState(true);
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

  const renderNode = (node: FolderNode, depth: number): ReactNode => {
    const isActive = activePath === node.path;
    const isHovered = hoveredPath === node.path;
    const isExpanded = expanded.has(node.path) || activePath.startsWith(`${node.path}/`);
    const isDropOver = dropTarget === node.path;
    const hasChildren = node.children.length > 0;

    const rowStyle: CSSProperties = {
      ...STYLES.row,
      paddingLeft: `${depth * 12 + 4}px`,
      backgroundColor: isDropOver
        ? 'var(--accent-soft, rgba(59, 130, 246, 0.16))'
        : isActive
          ? 'var(--surface-selected, rgba(128, 128, 128, 0.16))'
          : isHovered
            ? 'var(--pane-hover, rgba(128, 128, 128, 0.09))'
            : 'transparent',
      color: isActive
        ? 'var(--foreground, inherit)'
        : 'var(--foreground-muted, rgba(128, 128, 128, 0.92))',
      outline: isDropOver ? '1px dashed var(--accent, #3b82f6)' : 'none',
    };

    return h(
      'div',
      { key: node.path },
      h(
        'div',
        {
          role: 'treeitem',
          'aria-selected': isActive,
          'aria-expanded': hasChildren ? isExpanded : undefined,
          style: rowStyle,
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
                  style: STYLES.expandBtn,
                  onClick: (e: { stopPropagation: () => void }) => {
                    e.stopPropagation();
                    toggleExpand(node.path);
                  },
                },
                h(Icon, { name: isExpanded ? 'chevron-down' : 'chevron-right', size: 14 }),
              )
            : h('span', { style: STYLES.spacer, 'aria-hidden': 'true' }),
        ),
        h(
          'button',
          {
            type: 'button',
            style: STYLES.labelButton,
            tabIndex: -1,
          },
          h(
            'span',
            { style: STYLES.iconWrap },
            h(Icon, { name: isExpanded ? 'folder-open' : 'folder', size: 16 }),
          ),
          h(
            Text,
            {
              size: 'sm',
              weight: isActive ? 'medium' : 'normal',
              truncate: true,
            },
            node.name,
          ),
        ),
      ),
      isExpanded
        ? node.children.map((child) => renderNode(child, depth + 1))
        : null,
    );
  };

  return h(
    'aside',
    {
      role: 'tree',
      'aria-label': t('browser.folders'),
      style: STYLES.aside,
    },
    h(
      'div',
      { style: STYLES.sectionHeader },
      h(
        'button',
        {
          type: 'button',
          'aria-expanded': sectionOpen,
          style: { ...STYLES.labelButton, gap: '0.375rem' },
          onClick: () => setSectionOpen((v) => !v),
        },
        h(Icon, { name: sectionOpen ? 'chevron-down' : 'chevron-right', size: 14 }),
        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, t('browser.folders')),
      ),
    ),
    sectionOpen ? renderNode(root, 0) : null,
  );
}