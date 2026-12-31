// Client postMessage vers l'iframe proxy CryptPad (remplace l'usage direct du SDK).

import host from '@plugin-host';
import { CpError } from './errors.js';
import type {
  CryptPadConfig,
  CryptPadCredentials,
  DriveTree,
  ProxySession,
  UploadFileOptions,
  UploadFileResult,
} from './types.js';

export async function getProxyURL(conf: CryptPadConfig) {
  return conf.serverUrl + '/cryptpad_sdk_proxy.html';
}

const READY_TIMEOUT_MS = 15_000;
const MSG_SOURCE = 'cryptpad-sdk-proxy';
const MSG_TARGET = 'cryptpad-sdk-proxy';

type ProxyAction =
  | 'createClient'
  | 'connect'
  | 'connectWithSSO'
  | 'getDriveTree'
  | 'createFolder'
  | 'moveItem'
  | 'trashItem'
  | 'renameFile'
  | 'deleteFile'
  | 'uploadFile'
  | 'downloadFile'
  | 'close';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (percent: number) => void;
  onPending?: (pending: { id: string; size: number }) => boolean | Promise<boolean>;
}

interface ProxyInboundMessage {
  source?: string;
  type?: string;
  id?: string;
  event?: string;
  data?: { percent?: number; id?: string; size?: number };
  ok?: boolean;
  result?: unknown;
  error?: { message?: string };
}

export interface OpenProxySessionOptions {
  config: CryptPadConfig;
  credentials: CryptPadCredentials;
  signal?: AbortSignal;
  proxyUrl: string;
}

function createIframe(proxyUrl: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.src = proxyUrl;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.display = 'none';
  document.body.appendChild(iframe);
  return iframe;
}

function waitForReady(
  iframe: HTMLIFrameElement,
  expectedOrigin: string,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = <T,>(fn: (val: T) => void, val: T): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      fn(val);
    };
    const onMessage = (event: MessageEvent<ProxyInboundMessage>): void => {
      if (event.origin !== expectedOrigin) return;
      if (event.source !== iframe.contentWindow) return;
      const msg = event.data;
      if (msg?.source === MSG_SOURCE && msg?.type === 'ready') {
        finish(resolve, undefined);
      }
    };
    const onAbort = (): void => finish(reject, new CpError('cancelled'));
    const timer = setTimeout(() => finish(reject, new CpError('timeout')), READY_TIMEOUT_MS);

    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createBridge(iframe: HTMLIFrameElement, expectedOrigin: string) {
  const pending = new Map<string, PendingCall>();
  let disposed = false;

  const onMessage = async (event: MessageEvent<ProxyInboundMessage>): Promise<void> => {
    if (disposed) return;
    if (event.origin !== expectedOrigin) return;
    if (event.source !== iframe.contentWindow) return;
    const msg = event.data;
    if (!msg || msg.source !== MSG_SOURCE) return;

    if (msg.type === 'event' && msg.id) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      if (msg.event === 'uploadProgress') {
        entry.onProgress?.(msg.data?.percent ?? 0);
      } else if (msg.event === 'uploadPending') {
        let cancel = false;
        try {
          const pendingData = {
            id: String(msg.data?.id ?? ''),
            size: Number(msg.data?.size ?? 0),
          };
          cancel = entry.onPending ? await entry.onPending(pendingData) : false;
        } catch {
          cancel = false;
        }
        iframe.contentWindow?.postMessage(
          { target: MSG_TARGET, type: 'pendingResponse', id: msg.id, cancel: Boolean(cancel) },
          expectedOrigin,
        );
      }
      return;
    }

    if (msg.type === 'response' && msg.id) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error?.message || 'Proxy RPC error'));
    }
  };

  window.addEventListener('message', onMessage);

  function call<T>(
    action: ProxyAction,
    payload: Record<string, unknown> = {},
    callbacks: Pick<UploadFileOptions, 'onProgress' | 'onPending'> = {},
  ): Promise<T> {
    if (disposed) return Promise.reject(new Error('Proxy session is closed.'));
    const win = iframe.contentWindow;
    if (!win) return Promise.reject(new Error('Proxy iframe window is unavailable.'));

    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        onProgress: callbacks.onProgress,
        onPending: callbacks.onPending,
      });
      win.postMessage({ target: MSG_TARGET, id, action, payload }, expectedOrigin);
    });
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('message', onMessage);
    for (const [, entry] of pending) {
      entry.reject(new Error('Proxy session closed.'));
    }
    pending.clear();
    iframe.remove();
  }

  return { call, dispose };
}

/**
 * Ouvre une session CryptPad pilotée via l'iframe proxy.
 * Expose la même surface que `session` du SDK (hors `admin`).
 */
export async function openProxySession({
  config,
  credentials,
  signal,
  proxyUrl,
}: OpenProxySessionOptions): Promise<ProxySession> {
  const proxyOrigin = new URL(proxyUrl).origin;
  const iframe = createIframe(proxyUrl);
  const readyPromise = waitForReady(iframe, proxyOrigin, signal);
  const bridge = createBridge(iframe, proxyOrigin);

  let closed = false;
  const assertOpen = (): void => {
    if (closed) throw new Error('Session is closed.');
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    try {
      iframe.contentWindow?.postMessage(
        { target: MSG_TARGET, id: 'close', action: 'close', payload: {} },
        proxyOrigin,
      );
    } catch {
      /* iframe déjà détachée */
    }
    bridge.dispose();
  };

  try {
    await readyPromise;

    await bridge.call<{ ok: true }>('createClient', {
      serverUrl: config.serverUrl,
      loginSalt: config.loginSalt,
      websocketPath: config.websocketPath,
    });

    if (credentials.sso) {
      await bridge.call<{ ok: true }>('connectWithSSO', {
        seed: credentials.seed,
        password: credentials.password ?? '',
        sessionToken: credentials.sessionToken,
      });
    } else {
      await bridge.call<{ ok: true }>('connect', {
        username: credentials.username,
        password: credentials.password,
        sessionToken: credentials.sessionToken,
      });
    }

    // Cache local du dernier arbre pour garder `getDriveTree()` synchrone si besoin.
    let cachedTree = await bridge.call<DriveTree>('getDriveTree');

    const session: ProxySession = {
      getDriveTree() {
        assertOpen();
        return cachedTree;
      },
      async refreshDriveTree() {
        assertOpen();
        cachedTree = await bridge.call<DriveTree>('getDriveTree');
        return cachedTree;
      },
      async createFolder(path, name) {
        assertOpen();
        const res = await bridge.call<string[]>('createFolder', { path, name });
        if (!closed) await session.refreshDriveTree?.();
        return res;
      },
      async trashItem(path) {
        assertOpen();
        await bridge.call<{ ok: true }>('trashItem', { path });
        if (!closed) await session.refreshDriveTree?.();
      },
      async renameFile(path, newName) {
        assertOpen();
        await bridge.call<{ ok: true }>('renameFile', { path, newName });
        if (!closed) await session.refreshDriveTree?.();
      },
      async deleteFile(path) {
        assertOpen();
        await bridge.call<{ ok: true }>('deleteFile', { path });
        if (!closed) await session.refreshDriveTree?.();
      },
      async moveItem(fromPath, destinationPath) {
        assertOpen();
        const res = await bridge.call<unknown>('moveItem', { fromPath, destinationPath });
        if (!closed) await session.refreshDriveTree?.();
        return res;
      },
      async uploadFile(file, { name, path, onProgress, onPending } = {}) {
        assertOpen();
        const res = await bridge.call<UploadFileResult>(
          'uploadFile',
          { file, name, path, handlePending: Boolean(onPending) },
          { onProgress, onPending },
        );
        if (!closed) await session.refreshDriveTree?.();
        return res;
      },
      downloadFile(path) {
        assertOpen();
        return bridge.call<File>('downloadFile', { path });
      },
      close,
    };

    return session;
  } catch (err) {
    close();
    throw err;
  }
}