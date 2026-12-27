import { uniqueName } from './paths.js';
import type { DriveEntry, DriveTree, DriveTreeNode } from '../types.js';

// L'arbre brut du drive CryptPad vu comme des chemins "/dossier/fichier".

type FolderNode = Record<string, DriveTreeNode>;

const isFolder = (node: DriveTreeNode | undefined): node is FolderNode =>
  node !== null && typeof node === 'object';

const shown = (name: unknown): string => String(name).replace(/\//g, '/');

const DOC_EXTENSIONS: Array<[prefix: string, ext: string, mime: string]> = [
  ['/pad/', '.cryptpad.odt', 'application/vnd.oasis.opendocument.text'],
  ['/form/', '.cryptpad.db', 'application/x-sqlite3'],
  ['/whiteboard/', '.cryptpad.svg', 'image/svg+xml'],
  ['/diagram/', '.cryptpad.svg', 'image/svg+xml'],
  ['/code/', '.cryptpad.txt', 'text/plain'],
  ['/slide/', '.cryptpad.ods', 'application/vnd.oasis.opendocument.spreadsheet'],
  ['/kanban/', '.cryptpad.txt', 'text/plain'],
];

function resolveDocMeta(href?: string): { ext: string; mime: string } | null {
  if (!href) return null;
  for (const [prefix, ext, mime] of DOC_EXTENSIONS) {
    if (href.startsWith(prefix)) {
      return { ext, mime };
    }
  }
  return null;
}

function formatEntryName(rawName: string, href?: string): string {
  const cleaned = shown(rawName);
  if (!href || href.startsWith('/file/')) {
    return cleaned;
  }
  const meta = resolveDocMeta(href);
  if (!meta) return cleaned;
  return cleaned.toLowerCase().endsWith(meta.ext) ? cleaned : `${cleaned}${meta.ext}`;
}

/**
 * Map chemin -> entrée. `keys` est le chemin du SDK (['root', ...]).
 * Inclut les fichiers (/file/) et les documents CryptPad (/pad/, /form/, etc.)
 * avec une extension artificielle si absente. Les dossiers partagés sont ignorés.
 */
export function indexDrive(tree: DriveTree): Map<string, DriveEntry> {
  const entries = new Map<string, DriveEntry>();
  const add = (entry: DriveEntry): void => {
    entries.set(entry.path, entry);
  };

  add({ path: '/', name: '', isFolder: true, keys: ['root'], size: 0, type: '', modified: 0 });

  const walk = (node: FolderNode | undefined, base: string, keys: string[]): void => {
    const taken: string[] = [];
    const files: Array<[string, string | number, NonNullable<DriveTree['filesData']>[string]]> = [];

    for (const [key, value] of Object.entries(node ?? {})) {
      if (!isFolder(value)) {
        const data = tree.filesData?.[String(value)];
        if (data && typeof data.href === 'string') {
          files.push([key, value as string | number, data]);
        }
        continue;
      }
      const name = uniqueName(shown(key), taken);
      taken.push(name);
      const path = `${base}/${name}`;
      add({ path, name, isFolder: true, keys: [...keys, key], size: 0, type: '', modified: 0 });
      walk(value, path, [...keys, key]);
    }

    for (const [key, id, data] of files) {
      if (!data) continue;
      const baseName = data.filename || data.title || 'file';
      const name = uniqueName(formatEntryName(baseName, data.href), taken);
      taken.push(name);

      const docMeta = data.href && !data.href.startsWith('/file/') ? resolveDocMeta(data.href) : null;

      add({
        path: `${base}/${name}`,
        name,
        isFolder: false,
        keys: [...keys, key],
        fileId: String(id),
        size: 0,
        type: data.fileType || docMeta?.mime || 'application/octet-stream',
        modified: data.ctime || data.atime || 0,
        href: data.href,
        roHref: data.roHref,
        channel: data.channel,
        password: data.password || '',
      });
    }
  };
  walk(tree.root, '', ['root']);
  return entries;
}
