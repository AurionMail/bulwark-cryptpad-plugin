// L'arbre brut du drive CryptPad vu comme des chemins "/dossier/fichier".

import { uniqueName } from './paths.js';

const isFolder = (node) => node !== null && typeof node === 'object';
const shown = (name) => String(name).replace(/\//g, '/');

/**
 * Map chemin -> entrée. `keys` est le chemin du SDK (['root', ...]). Seuls les
 * fichiers (/file/) sont listés : le lien d'un document CryptPad donnerait un
 * droit de modification. Les dossiers partagés sont ignorés.
 */
export function indexDrive(tree) {
  const entries = new Map();
  const add = (entry) => entries.set(entry.path, entry);
  add({ path: '/', name: '', isFolder: true, keys: ['root'], size: 0, type: '', modified: 0 });
  const walk = (node, base, keys) => {
    const taken = [];
    const files = [];
    for (const [key, value] of Object.entries(node ?? {})) {
      if (!isFolder(value)) {
        const data = tree.filesData?.[value];
        if (data && typeof data.href === 'string' && data.href.startsWith('/file/')) files.push([key, value, data]);
        continue;
      }
      const name = uniqueName(shown(key), taken);
      taken.push(name);
      const path = `${base}/${name}`;
      add({ path, name, isFolder: true, keys: [...keys, key], size: 0, type: '', modified: 0 });
      walk(value, path, [...keys, key]);
    }
    for (const [key, id, data] of files) {
      const name = uniqueName(shown(data.filename || data.title || 'file'), taken);
      taken.push(name);
      add({
        path: `${base}/${name}`, name, isFolder: false, keys: [...keys, key], fileId: String(id),
        size: 0, type: data.fileType || 'application/octet-stream',
        modified: data.ctime || data.atime || 0,
        href: data.href, channel: data.channel, password: data.password || '',
      });
    }
  };
  walk(tree.root, '', ['root']);
  return entries;
}
