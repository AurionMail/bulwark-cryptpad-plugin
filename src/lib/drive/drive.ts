import { uniqueName } from './paths.js';
import type { DriveEntry, DriveTree, DriveTreeNode } from '../types.js';

// L'arbre brut du drive CryptPad vu comme des chemins "/dossier/fichier".

type FolderNode = Record<string, DriveTreeNode>;

const isFolder = (node: DriveTreeNode | undefined): node is FolderNode =>
  node !== null && typeof node === 'object';

const shown = (name: unknown): string => String(name).replace(/\//g, '/');

/**
 * Map chemin -> entrée. `keys` est le chemin du SDK (['root', ...]). Seuls les
 * fichiers (/file/) sont listés : le lien d'un document CryptPad donnerait un
 * droit de modification. Les dossiers partagés sont ignorés.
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
        if (data && typeof data.href === 'string' && data.href.startsWith('/file/')) {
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
      const name = uniqueName(shown(data.filename || data.title || 'file'), taken);
      taken.push(name);
      add({
        path: `${base}/${name}`,
        name,
        isFolder: false,
        keys: [...keys, key],
        fileId: String(id),
        size: 0,
        type: data.fileType || 'application/octet-stream',
        modified: data.ctime || data.atime || 0,
        href: data.href,
        channel: data.channel,
        password: data.password || '',
      });
    }
  };
  walk(tree.root, '', ['root']);
  return entries;
}
