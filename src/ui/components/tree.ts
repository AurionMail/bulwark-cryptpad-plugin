import { createElement as h, type DragEvent, type ReactNode, useMemo, useState } from 'react';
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
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '0.25rem',
            paddingLeft: `${depth * 0.85 + 0.5}rem`,
            paddingRight: '0.5rem',
            paddingBlock: '0.3rem',
            cursor: 'pointer',
            borderRadius: '4px',
            background: isDropOver
              ? 'var(--accent-soft, rgba(59,130,246,0.16))'
              : isActive
                ? 'var(--surface-selected, rgba(0,0,0,0.07))'
                : 'transparent',
            outline: isDropOver ? '1px dashed var(--accent, #3b82f6)' : 'none',
          },
          onDragOver: (e: DragEvent<HTMLDivElement>) => {
            if (!e.dataTransfer?.types?.includes('application/x-cryptpad-paths')) return;
            if (!canAcceptDrop(node.path)) return;
            e.preventDefault();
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
        hasChildren
          ? h(
              'button',
              {
                type: 'button',
                'aria-label': t('browser.toggleFolder', { name: node.name }),
                style: {
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                },
                onClick: (e: { stopPropagation: () => void }) => {
                  e.stopPropagation();
                  toggleExpand(node.path);
                },
              },
              h(Icon, { name: isExpanded ? 'chevron-down' : 'chevron-right', size: 14 }),
            )
          : h('span', { style: { width: '14px', display: 'inline-block' } }),
        h(Icon, { name: isExpanded ? 'folder-open' : 'folder', size: 16 }),
        h(Text, { size: 'sm', weight: isActive ? 'medium' : 'normal', truncate: true }, node.name),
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
      style: {
        width: '240px',
        minWidth: '200px',
        maxWidth: '300px',
        borderRight: '1px solid var(--border-subtle, rgba(0,0,0,0.1))',
        padding: '0.5rem 0.25rem',
        overflowY: 'auto',
        flexShrink: 0,
      },
    },
    renderNode(root, 0),
  );
}