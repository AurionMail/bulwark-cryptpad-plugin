import { indexDrive } from './drive/drive.js';
import { CpError, errorFromException } from './errors.js';
import { baseName, joinPath, normalizePath, parentPath } from './drive/paths.js';
import { getSession } from './auth/session.js';
import { sortEntries } from './drive/sort.js';
import type {
  CryptPadConnection,
  DriveEntry,
  PluginHostApi,
  SessionContext,
  UploadFileResult,
} from './types.js';

// Le drive CryptPad de l'utilisateur, sous l'interface qu'attend le plugin.

export interface UploadOptions {
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}

export interface BatchResult {
  succeeded: DriveEntry[];
  failed: Array<{ entry: DriveEntry; error: unknown }>;
}

export function normalizeFolderPath(path: string): string {
  return normalizePath(path);
}

export function canMoveEntry(entry: DriveEntry, targetFolder: string): boolean {
  const dest = normalizePath(targetFolder);
  const src = normalizePath(entry.path);
  if (src === '/' || src === dest) return false;
  if (entry.isFolder && (dest === src || dest.startsWith(`${src}/`))) {
    return false;
  }
  return true;
}

export interface CryptPadClient {
  origin: string;
  list(path: string, locale?: string): Promise<DriveEntry[]>;
  listFolders(locale?: string): Promise<DriveEntry[]>;
  stat(path: string): Promise<DriveEntry | null>;
  search(query: string, options?: { limit?: number }): Promise<DriveEntry[]>;
  recent(options?: { limit?: number }): Promise<DriveEntry[]>;
  mkdir(path: string): Promise<void>;
  mkdirp(path: string): Promise<void>;
  names(path: string): Promise<string[]>;
  download(entry: Pick<DriveEntry, 'path'>): Promise<File>;
  upload(path: string, file: File | Blob, options?: UploadOptions): Promise<UploadFileResult>;
  move(fromPath: string, destinationPath: string): Promise<void>;
  moveMany(entries: DriveEntry[], destinationPath: string): Promise<BatchResult>;
  remove(path: string): Promise<void>;
  removeMany(entries: DriveEntry[]): Promise<BatchResult>;
  share(path: string, ro?: boolean): Promise<{ url: string; name: string }>;
  webUrl(entry: Pick<DriveEntry, 'isFolder' | 'href'>): string;
  joinPath: typeof joinPath;
}

export function createClient(api: PluginHostApi, conn: Pick<CryptPadConnection, 'origin'>): CryptPadClient {
  const { origin } = conn;

  /** La session et l'index à jour du drive. */
  async function drive({ refresh = false }: { refresh?: boolean } = {}): Promise<{
    ctx: SessionContext;
    entries: Map<string, DriveEntry>;
  }> {
    const ctx = await getSession(api);
    const tree =
      refresh && ctx.session.refreshDriveTree
        ? await ctx.session.refreshDriveTree()
        : ctx.session.getDriveTree();
    return { ctx, entries: indexDrive(tree) };
  }

  async function need(path: string): Promise<{ ctx: SessionContext; entry: DriveEntry }> {
    const { ctx, entries } = await drive();
    const entry = entries.get(normalizePath(path));
    if (!entry) throw new CpError('not_found');
    return { ctx, entry };
  }

  const guard = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      throw errorFromException(err);
    }
  };

  const client: CryptPadClient = {
    origin,

    async list(path, locale) {
      const self = normalizePath(path);
      const { entries } = await drive({ refresh: true });
      if (!entries.get(self)?.isFolder) throw new CpError('not_found');
      return sortEntries(
        [...entries.values()].filter((e) => e.path !== self && parentPath(e.path) === self),
        locale,
      );
    },

    async listFolders(locale) {
      const { entries } = await drive({ refresh: true });
      return sortEntries(
        [...entries.values()].filter((e) => e.isFolder && e.path !== '/'),
        locale,
      );
    },

    async stat(path) {
      return (await drive()).entries.get(normalizePath(path)) ?? null;
    },

    async search(query, { limit = 50 } = {}) {
      const q = String(query ?? '').trim().toLowerCase();
      if (!q) return [];
      return [...(await drive()).entries.values()]
        .filter((e) => e.path !== '/' && e.name.toLowerCase().includes(q))
        .slice(0, limit);
    },

    async recent({ limit = 50 } = {}) {
      return [...(await drive()).entries.values()]
        .filter((e) => !e.isFolder)
        .sort((a, b) => b.modified - a.modified)
        .slice(0, limit);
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
      if (p === '/' || (await client.stat(p))) return;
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

    async download(entry) {
      const { ctx, entry: fresh } = await need(entry.path);
      return guard(() => ctx.session.downloadFile(fresh.keys));
    },

    /**
     * Chiffre et envoie un fichier. CryptPad n'admet qu'un envoi en attente par
     * compte : ils passent un par un, et un reste d'envoi abandonné est annulé.
     */
    async upload(path, file, { onProgress, signal } = {}) {
      const { ctx, entry: folder } = await need(parentPath(path));
      const run = async (): Promise<UploadFileResult> => {
        const check = (): void => {
          if (signal?.aborted) throw new CpError('cancelled');
        };
        check();
        return guard(() =>
          ctx.session.uploadFile(file, {
            name: baseName(path),
            path: folder.keys.slice(1),
            onPending: () => true,
            onProgress: (percent) => {
              check();
              onProgress?.(Math.round((file.size * percent) / 100), file.size);
            },
          }),
        );
      };
      const done = ctx.uploads.then(run);
      ctx.uploads = done.catch(() => {});
      return done;
    },

    async move(fromPath, destinationPath) {
      const dest = normalizePath(destinationPath);
      const { ctx, entries } = await drive();
      const entry = entries.get(normalizePath(fromPath));
      if (!entry) throw new CpError('not_found');
      if (!canMoveEntry(entry, dest)) {
        throw new CpError('unknown', { detail: `Invalid destination: ${dest}` });
      }
      const targetFolder = entries.get(dest);
      if (!targetFolder?.isFolder) throw new CpError('not_found');
      if (typeof ctx.session.moveItem !== 'function') {
        throw new CpError('unsupported', { detail: 'moveItem is not supported by session.' });
      }
      console.log(entry.keys, targetFolder.keys);
      return guard(async () => ctx.session.moveItem(entry.keys, targetFolder.keys));
    },

    async moveMany(entries, destinationPath) {
      const dest = normalizePath(destinationPath);
      const succeeded: DriveEntry[] = [];
      const failed: Array<{ entry: DriveEntry; error: unknown }> = [];

      for (const entry of entries) {
        try {
          await client.move(entry.path, dest);
          succeeded.push(entry);
        } catch (error) {
          failed.push({ entry, error });
        }
      }

      return { succeeded, failed };
    },

    /** Retire le fichier du drive (les liens déjà donnés ne sont pas révoqués). */
    async remove(path) {
      const { ctx, entry } = await need(path);
      await guard(() => ctx.session.deleteFile(entry.keys));
    },

    async removeMany(entries) {
      const succeeded: DriveEntry[] = [];
      const failed: Array<{ entry: DriveEntry; error: unknown }> = [];

      for (const entry of entries) {
        try {
          await client.remove(entry.path);
          succeeded.push(entry);
        } catch (error) {
          failed.push({ entry, error });
        }
      }

      return { succeeded, failed };
    },

    /** Le lien CryptPad du fichier : la clé est dedans, quiconque l'a peut lire. */
    async share(path, ro = false) {
      const { ctx, entry } = await need(path);
      if (ro && entry.roHref) {
        return { url: ctx.config.publicUrl + entry.roHref, name: entry.name };
      }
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