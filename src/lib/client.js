// Le drive CryptPad de l'utilisateur, sous l'interface qu'attend le plugin.

import { downloadFile } from './blob.js';
import { indexDrive } from './drive.js';
import { CpError, errorFromException } from './errors.js';
import { baseName, joinPath, normalizePath, parentPath } from './paths.js';
import { getSession } from './session.js';
import { sortEntries } from './sort.js';

export function createClient(api, conn) {
  const { origin } = conn;

  /** La session et l'index à jour du drive. */
  async function drive() {
    const ctx = await getSession(api);
    return { ctx, entries: indexDrive(ctx.session.getDriveTree()) };
  }

  async function need(path) {
    const { ctx, entries } = await drive();
    const entry = entries.get(normalizePath(path));
    if (!entry) throw new CpError('not_found');
    return { ctx, entry };
  }

  const guard = async (fn) => {
    try { return await fn(); } catch (err) { throw errorFromException(err); }
  };

  const client = {
    origin,

    async list(path, locale) {
      const self = normalizePath(path);
      const { entries } = await drive();
      if (!entries.get(self)?.isFolder) throw new CpError('not_found');
      return sortEntries([...entries.values()].filter((e) => e.path !== self && parentPath(e.path) === self), locale);
    },

    async stat(path) {
      return (await drive()).entries.get(normalizePath(path)) ?? null;
    },

    async search(query, { limit = 50 } = {}) {
      const q = String(query ?? '').trim().toLowerCase();
      if (!q) return [];
      return [...(await drive()).entries.values()].filter((e) => e.path !== '/' && e.name.toLowerCase().includes(q)).slice(0, limit);
    },

    async recent({ limit = 50 } = {}) {
      return [...(await drive()).entries.values()].filter((e) => !e.isFolder).sort((a, b) => b.modified - a.modified).slice(0, limit);
    },

    /** Crée un dossier ; s'il existe déjà, rien à faire. */
    async mkdir(path) {
      const { ctx, entries } = await drive();
      const target = normalizePath(path);
      if (entries.get(target)?.isFolder) return;
      const parent = entries.get(parentPath(target));
      if (!parent?.isFolder) throw new CpError('not_found');
      await guard(() => ctx.session.createFolder(parent.keys, baseName(target)));
    },

    async mkdirp(path) {
      const p = normalizePath(path);
      if (p === '/' || await client.stat(p)) return;
      await client.mkdirp(parentPath(p));
      await client.mkdir(p);
    },

    async names(path) {
      try {
        return (await client.list(path)).map((e) => e.name);
      } catch (err) {
        if (err instanceof CpError && err.code === 'not_found') return [];
        throw err;
      }
    },

    async download(entry, opts = {}) {
      const { ctx, entry: fresh } = await need(entry.path);
      return guard(() => downloadFile(ctx.config.serverUrl, fresh, opts));
    },

    /**
     * Chiffre et envoie un fichier. CryptPad n'admet qu'un envoi en attente par
     * compte : ils passent un par un, et un reste d'envoi abandonné est annulé.
     */
    async upload(path, file, { onProgress, signal } = {}) {
      const { ctx, entry: folder } = await need(parentPath(path));
      const run = async () => {
        const check = () => { if (signal?.aborted) throw new CpError('cancelled'); };
        check();
        await guard(() => ctx.session.uploadFile(file, {
          name: baseName(path),
          path: folder.keys.slice(1),
          onPending: () => true,
          // Lever ici est le seul moyen d'interrompre le SDK.
          onProgress: (percent) => { check(); onProgress?.(Math.round(file.size * percent / 100), file.size); },
        }));
      };
      const done = ctx.uploads.then(run);
      ctx.uploads = done.catch(() => {});
      return done;
    },

    /** Retire le fichier du drive (les liens déjà donnés ne sont pas révoqués). */
    async remove(path) {
      const { ctx, entry } = await need(path);
      await guard(() => ctx.session.deleteFile(entry.keys));
    },

    /** Le lien CryptPad du fichier : la clé est dedans, quiconque l'a peut lire. */
    async share(path) {
      const { ctx, entry } = await need(path);
      // Ni les dossiers, ni les fichiers à mot de passe.
      if (entry.isFolder || entry.password) throw new CpError('share_forbidden');
      return { url: ctx.config.publicUrl + entry.href, name: entry.name };
    },

    webUrl(entry) {
      return !entry.isFolder && entry.href ? origin + entry.href : `${origin}/drive/`;
    },

    joinPath,
  };

  return client;
}
