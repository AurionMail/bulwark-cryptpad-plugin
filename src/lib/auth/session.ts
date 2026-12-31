import { getCryptPadCredentials } from './auth.js';
import { cryptpadConfig } from './config.js';
import { CpError, errorFromException, switchedError } from '../errors.js';
import { LOGIN_KEY } from './login.js';
import { getProxyURL, openProxySession } from '../proxy-session.js';
import type {
  CryptPadConfig,
  CryptPadCredentials,
  DriveTree,
  PluginHostApi,
  ProxySession,
  SessionContext,
  UploadFileOptions,
  UploadFileResult,
} from '../types.js';

// Une seule session CryptPad par onglet, ouverte dans la frame background (qui
// n'est jamais fermée). Les autres frames (page, dialogues) passent par elle :
// elles l'appellent directement, les frames du plugin ayant la même origine.

const CONNECT_TIMEOUT_MS = 45_000;

interface CurrentSessionEntry {
  login: string | null;
  promise: Promise<SessionContext>;
}

let current: CurrentSessionEntry | null = null;

const HOST_PROP = '__cryptpadSessionHost';

/** Ce que la frame background offre aux autres. `login` désigne le compte mail demandeur. */
interface SessionHost {
  attach(login: string | null): Promise<{ config: CryptPadConfig; user: string; tree: DriveTree }>;
  refreshDriveTree(login: string | null): Promise<DriveTree>;
  createFolder(login: string | null, path: string[], name: string): Promise<string[]>;
  moveItem(
    login: string | null,
    fromPaths: string[] | string[][],
    destinationPath: string[],
  ): Promise<unknown>;
  trashItem(login: string | null, paths: string[] | string[][]): Promise<void>;
  renameFile(login: string | null, path: string[], newName: string): Promise<void>;
  deleteFile(login: string | null, paths: string[] | string[][]): Promise<void>;
  uploadFile(
    login: string | null,
    file: File | Blob,
    options: UploadFileOptions,
  ): Promise<UploadFileResult>;
  downloadFile(login: string | null, path: string[]): Promise<File>;
  close(): void;
}

/** Vrai dans la frame background seulement. */
let isHost = false;

/** Ferme ce que cette frame tient, sans toucher à la frame background. */
function closeLocal(): void {
  const old = current;
  current = null;
  old?.promise.then(
    ({ session }) => session.close(),
    () => {},
  );
}

/** Ferme la session, y compris celle de la frame background (déconnexion, changement de compte). */
export function closeSession(): void {
  closeLocal();
  if (!isHost) findHost()?.close();
}

export async function credentialsFor(): Promise<CryptPadCredentials | null> {
  return getCryptPadCredentials();
}

async function open(api: PluginHostApi): Promise<SessionContext> {
  const credentials = await credentialsFor();
  if (!credentials) throw new CpError('not_connected');
  const config = await cryptpadConfig(api);
  const proxyUrl = await getProxyURL(config);

  const controller = new AbortController();
  const connecting = openProxySession({ config, credentials, signal: controller.signal, proxyUrl });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  connecting.then(
    (s) => {
      if (late) s.close();
    },
    () => {},
  );

  try {
    const session = await Promise.race([
      connecting,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          late = true;
          controller.abort();
          reject(new CpError('timeout'));
        }, CONNECT_TIMEOUT_MS);
      }),
    ]);
    const user = credentials.label || credentials.username || 'SSO';
    return { session, config, user, uploads: Promise.resolve() };
  } catch (err) {
    throw errorFromException(err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function activeLoginId(api: PluginHostApi): Promise<string | null> {
  const record = await api.storage.get<{ id?: string }>(LOGIN_KEY);
  return record?.id ?? null;
}

/** La session tenue par cette frame pour le compte `login`, ouverte au besoin. */
function cached(login: string | null, create: () => Promise<SessionContext>): Promise<SessionContext> {
  if (current && current.login !== login) closeLocal();
  if (!current) {
    const mine: CurrentSessionEntry = { login, promise: create() };
    current = mine;
    mine.promise.catch(() => {
      if (current === mine) current = null;
    });
  }
  return current.promise;
}

/** La session du compte actif : { session, config, user, uploads }. */
export async function getSession(api: PluginHostApi): Promise<SessionContext> {
  if (api.isActive && !(await api.isActive())) throw switchedError();
  const login = await activeLoginId(api);
  const host = isHost ? null : findHost();
  if (!isHost && !host) {
    console.warn('[CryptPad] frame background introuvable : session ouverte dans cette frame.');
  }
  return cached(login, () => (host ? attach(host, login) : open(api)));
}

// --- Côté frame background --------------------------------------------------

/**
 * À appeler une fois, depuis activate() : cette frame tient la session et la
 * prête aux autres.
 */
export function initSessionHost(api: PluginHostApi): void {
  isHost = true;

  async function run<T>(login: string | null, fn: (ctx: SessionContext) => Promise<T>): Promise<T> {
    if ((await activeLoginId(api)) !== login) throw switchedError();
    const ctx = await getSession(api);
    try {
      return await fn(ctx);
    } catch (err) {
      // La session vit longtemps : si la liaison est tombée, on en rouvrira une.
      if (errorFromException(err).code === 'unreachable') closeLocal();
      throw err;
    }
  }

  const refresh = ({ session }: SessionContext): Promise<DriveTree> =>
    session.refreshDriveTree ? session.refreshDriveTree() : Promise.resolve(session.getDriveTree());

  const host: SessionHost = Object.freeze({
    attach: (login: string | null) =>
      run(login, async (ctx) => ({ config: ctx.config, user: ctx.user, tree: await refresh(ctx) })),
    refreshDriveTree: (login: string | null) => run(login, refresh),
    createFolder: (login: string | null, path: string[], name: string) =>
      run(login, ({ session }) => session.createFolder(path, name)),
    moveItem: (login: string | null, fromPath: string[] | string[][], destinationPath: string[]) =>
      run(login, async ({ session }) => {
        if (typeof session.moveItem !== 'function') {
          throw new CpError('unsupported', { detail: 'moveItem is not supported by session' });
        }
        return session.moveItem(fromPath, destinationPath);
      }),
    trashItem: (login: string | null, paths: string[] | string[][]) =>
      run(login, ({ session }) => session.trashItem(paths)),
    renameFile: (login: string | null, path: string[], newName: string) =>
      run(login, ({ session }) => session.renameFile(path, newName)),
    deleteFile: (login: string | null, paths: string[] | string[][]) =>
      run(login, ({ session }) => session.deleteFile(paths)),
    uploadFile: (
      login: string | null,
      file: File | Blob,
      { name, path, onProgress, onPending }: UploadFileOptions,
    ) =>
      run(login, (ctx) => {
        // Une seule file d'envoi pour toutes les frames : CryptPad n'admet
        // qu'un envoi en attente par compte.
        const done = ctx.uploads.then(() =>
          ctx.session.uploadFile(file, {
            name,
            path,
            // Fonctions de cette frame : un dialogue fermé ne doit pas bloquer la file.
            onPending: onPending ? () => true : undefined,
            onProgress: (percent) => {
              try {
                onProgress?.(percent);
              } catch {
                /* envoi annulé ou dialogue fermé */
              }
            },
          }),
        );
        ctx.uploads = done.catch(() => {});
        return done;
      }),
    downloadFile: (login: string | null, path: string[]) =>
      run(login, ({ session }) => session.downloadFile(path)),
    close: closeLocal,
  });

  Object.defineProperty(globalThis, HOST_PROP, { value: host, configurable: true });
}

// --- Côté page et dialogues -------------------------------------------------

function findHost(): SessionHost | null {
  try {
    const frames = (globalThis as any).parent?.frames;
    const count = Number(frames?.length) || 0;
    for (let i = 0; i < count; i++) {
      try {
        const candidate = frames[i]?.[HOST_PROP];
        if (candidate) return candidate as SessionHost;
      } catch {
        /* frame d'une autre origine */
      }
    }
  } catch {
    /* parent inaccessible */
  }
  return null;
}

/** Une erreur venue d'une autre frame échoue à `instanceof` : on la recrée ici. */
function adopt(err: unknown): Error {
  const e = err as Partial<CpError> | undefined;
  if (e?.name === 'CpError' && e.code) {
    return new CpError(e.code, { status: e.status, detail: e.detail });
  }
  return new Error(e?.message ?? String(err));
}

async function relay<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw adopt(err);
  }
}

/** La même surface que la session du proxy, servie par la frame background. */
async function attach(host: SessionHost, login: string | null): Promise<SessionContext> {
  const first = await relay(() => host.attach(login));
  // Copies : les objets doivent appartenir à cette frame.
  let tree = structuredClone(first.tree);
  let closed = false;

  const assertOpen = (): void => {
    if (closed) throw new Error('Session is closed.');
  };

  const refreshDriveTree = async (): Promise<DriveTree> => {
    assertOpen();
    tree = structuredClone(await relay(() => host.refreshDriveTree(login)));
    return tree;
  };

  const session: ProxySession = {
    getDriveTree() {
      assertOpen();
      return tree;
    },
    refreshDriveTree,
    async createFolder(path, name) {
      assertOpen();
      const res = await relay(() => host.createFolder(login, path, name));
      await refreshDriveTree();
      return [...res];
    },
    async moveItem(fromPath, destinationPath) {
      assertOpen();
      const res = await relay(() => host.moveItem(login, fromPath, destinationPath));
      await refreshDriveTree();
      return res;
    },
    async trashItem(paths) {
      assertOpen();
      await relay(() => host.trashItem(login, paths));
      await refreshDriveTree();
    },
    async renameFile(path, newName) {
      assertOpen();
      await relay(() => host.renameFile(login, path, newName));
      await refreshDriveTree();
    },
    async deleteFile(path) {
      assertOpen();
      await relay(() => host.deleteFile(login, path));
      await refreshDriveTree();
    },
    async uploadFile(file, options) {
      assertOpen();
      const res = await relay(() => host.uploadFile(login, file, options));
      await refreshDriveTree();
      return structuredClone(res);
    },
    async downloadFile(path) {
      assertOpen();
      const file = await relay(() => host.downloadFile(login, path));
      // Sans cette copie, `instanceof Blob` serait faux dans cette frame.
      return new File([file], file.name, { type: file.type, lastModified: file.lastModified });
    },
    close() {
      closed = true; // la session de la frame background reste ouverte
    },
  };

  const { publicUrl, serverUrl, loginSalt, websocketPath } = first.config;
  return {
    session,
    config: { publicUrl, serverUrl, loginSalt, websocketPath },
    user: first.user,
    uploads: Promise.resolve(),
  };
}