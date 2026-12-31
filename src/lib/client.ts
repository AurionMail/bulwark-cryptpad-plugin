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

interface TrashRecord {
  element: unknown;
  path: string[];
}

export interface UploadOptions {
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}

/** A top-level item of the CryptPad trash. `keys` is ['trash', name, index, 'element']. */
export interface TrashEntry extends DriveEntry {
  /** Drive path of the folder the item was in. */
  originalKeys: string[];
  /** The raw trash record, to detect that the index now points elsewhere. */
  signature: string;
}

export interface RestoreResult {
  restored: number;
  errors: unknown[];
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
  /** Moves all the entries in one call; resolves to how many were moved. */
  moveMany(entries: DriveEntry[], destinationPath: string): Promise<number>;
  trashMany(entries: DriveEntry[]): Promise<void>;
  /** The name to offer in a rename prompt (without the extension added for documents). */
  editableName(entry: DriveEntry): Promise<string>;
  rename(entry: DriveEntry, newName: string): Promise<void>;
  listTrash(locale?: string): Promise<TrashEntry[]>;
  restoreMany(entries: TrashEntry[]): Promise<RestoreResult>;
  deleteTrash(entries: TrashEntry[]): Promise<void>;
  remove(path: string): Promise<void>;
  /** Permanently deletes all the entries in one call. */
  removeMany(entries: DriveEntry[]): Promise<void>;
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

  /** Refuses to act if the trash changed since it was listed. */
  async function checkTrash(selected: TrashEntry[]): Promise<SessionContext> {
    const { ctx } = await drive({ refresh: true });
    const trash = ctx.session.getDriveTree().trash ?? {};
    for (const { keys, signature } of selected) {
      const record = (trash[keys[1] ?? ''] as TrashRecord[] | undefined)?.[Number(keys[2])];
      if (JSON.stringify(record) !== signature) throw new CpError('not_found');
    }
    return ctx;
  }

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

    async moveMany(entries, destinationPath) {
      const dest = normalizePath(destinationPath);
      const { ctx, entries: index } = await drive({ refresh: true });
      const target = index.get(dest);
      if (!target?.isFolder) throw new CpError('not_found');
      const moving = entries.filter((entry) => canMoveEntry(entry, dest));
      if (!moving.length) {
        throw new CpError('unknown', { detail: `Invalid destination: ${dest}` });
      }
      await guard(() => ctx.session.moveItem(moving.map((e) => e.keys), target.keys));
      return moving.length;
    },

    async trashMany(entries) {
      const { ctx } = await drive();
      await guard(() => ctx.session.trashItem(entries.map((e) => e.keys)));
    },

    async editableName(entry) {
      if (entry.isFolder) return entry.keys[entry.keys.length - 1] ?? entry.name;
      const { ctx } = await drive();
      const data = ctx.session.getDriveTree().filesData?.[String(entry.fileId)];
      return data?.filename || data?.title || entry.name;
    },

    async rename(entry, newName) {
      const { ctx } = await drive();
      await guard(() => ctx.session.renameFile(entry.keys, newName));
    },

    async listTrash(locale) {
      const { ctx } = await drive({ refresh: true });
      const tree = ctx.session.getDriveTree();
      const found: TrashEntry[] = [];
      for (const [key, records] of Object.entries(tree.trash ?? {})) {
        if (!Array.isArray(records)) continue;
        (records as TrashRecord[]).forEach((record, i) => {
          const isFolder = record.element !== null && typeof record.element === 'object';
          const data = isFolder ? undefined : tree.filesData?.[String(record.element)];
          // Shared folders have no file data: the proxy does not handle them.
          if (!isFolder && !data) return;
          const keys = ['trash', key, String(i), 'element'];
          found.push({
            path: JSON.stringify(keys),
            name: isFolder ? key : data?.filename || data?.title || 'file',
            isFolder,
            keys,
            size: 0,
            type: data?.fileType ?? '',
            modified: data?.ctime || data?.atime || 0,
            originalKeys: record.path,
            signature: JSON.stringify(record),
          });
        });
      }
      return sortEntries(found, locale) as TrashEntry[];
    },

    async restoreMany(entries) {
      const ctx = await checkTrash(entries);
      // Removing an item shifts the higher indexes of the same name: go backwards.
      const ordered = [...entries].sort((a, b) => Number(b.keys[2]) - Number(a.keys[2]));
      const result: RestoreResult = { restored: 0, errors: [] };
      for (const entry of ordered) {
        // Back to where it was, or to the root if that folder is gone.
        let node: unknown = ctx.session.getDriveTree().root;
        for (const key of entry.originalKeys.slice(1)) {
          node = (node as Record<string, unknown> | undefined)?.[key];
        }
        const target = node && typeof node === 'object' ? entry.originalKeys : ['root'];
        try {
          await guard(() => ctx.session.moveItem([entry.keys], target));
          result.restored++;
        } catch (error) {
          result.errors.push(error);
        }
      }
      return result;
    },

    async deleteTrash(entries) {
      const ctx = await checkTrash(entries);
      await guard(() => ctx.session.deleteFile(entries.map((e) => e.keys)));
    },

    /** Retire le fichier du drive (les liens déjà donnés ne sont pas révoqués). */
    async remove(path) {
      const { ctx, entry } = await need(path);
      await guard(() => ctx.session.deleteFile(entry.keys));
    },

    async removeMany(entries) {
      const { ctx } = await drive();
      await guard(() => ctx.session.deleteFile(entries.map((e) => e.keys)));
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