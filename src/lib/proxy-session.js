// Client postMessage vers l'iframe proxy CryptPad (remplace l'usage direct du SDK).

import { CpError } from './errors.js';

// TODO : remplacer par la logique de résolution dynamique de l'URL du proxy.
export const PROXY_URL = 'https://pad.aurionmail.org/cryptpad_sdk_proxy.html';
export const PROXY_ORIGIN = new URL(PROXY_URL).origin;

const READY_TIMEOUT_MS = 15_000;
const MSG_SOURCE = 'cryptpad-sdk-proxy';
const MSG_TARGET = 'cryptpad-sdk-proxy';

function createIframe(proxyUrl) {
  const iframe = document.createElement('iframe');
  iframe.src = proxyUrl;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.display = 'none';
  document.body.appendChild(iframe);
  return iframe;
}

function waitForReady(iframe, expectedOrigin, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      fn(val);
    };
    const onMessage = (event) => {
      if (event.origin !== expectedOrigin) return;
      if (event.source !== iframe.contentWindow) return;
      const msg = event.data;
      if (msg?.source === MSG_SOURCE && msg?.type === 'ready') {
        finish(resolve);
      }
    };
    const onAbort = () => finish(reject, new CpError('cancelled'));
    const timer = setTimeout(() => finish(reject, new CpError('timeout')), READY_TIMEOUT_MS);

    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createBridge(iframe, expectedOrigin) {
  const pending = new Map();
  let disposed = false;

  const onMessage = async (event) => {
    if (disposed) return;
    if (event.origin !== expectedOrigin) return;
    if (event.source !== iframe.contentWindow) return;
    const msg = event.data;
    if (!msg || msg.source !== MSG_SOURCE) return;

    if (msg.type === 'event') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      if (msg.event === 'uploadProgress') {
        entry.onProgress?.(msg.data?.percent ?? 0);
      } else if (msg.event === 'uploadPending') {
        let cancel = false;
        try {
          cancel = entry.onPending ? await entry.onPending(msg.data) : false;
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

    if (msg.type === 'response') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error?.message || 'Proxy RPC error'));
    }
  };

  window.addEventListener('message', onMessage);

  function call(action, payload = {}, callbacks = {}) {
    if (disposed) return Promise.reject(new Error('Proxy session is closed.'));
    const win = iframe.contentWindow;
    if (!win) return Promise.reject(new Error('Proxy iframe window is unavailable.'));

    const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve, reject) => {
      pending.set(id, {
        resolve,
        reject,
        onProgress: callbacks.onProgress,
        onPending: callbacks.onPending,
      });
      win.postMessage({ target: MSG_TARGET, id, action, payload }, expectedOrigin);
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('message', onMessage);
    for (const [id, entry] of pending) {
      entry.reject(new Error('Proxy session closed.'));
      pending.delete(id);
    }
    iframe.remove();
  }

  return { call, dispose };
}

/**
 * Ouvre une session CryptPad pilotée via l'iframe proxy.
 * Expose la même surface que `session` du SDK (hors `admin`).
 */
export async function openProxySession({ config, credentials, signal, proxyUrl = PROXY_URL }) {
  const proxyOrigin = new URL(proxyUrl).origin;
  const iframe = createIframe(proxyUrl);
  const readyPromise = waitForReady(iframe, proxyOrigin, signal);
  const bridge = createBridge(iframe, proxyOrigin);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      iframe.contentWindow?.postMessage(
        { target: MSG_TARGET, id: 'close', action: 'close', payload: {} },
        proxyOrigin,
      );
    } catch { /* iframe déjà détachée */ }
    bridge.dispose();
  };

  try {
    await readyPromise;

    await bridge.call('createClient', {
      serverUrl: config.serverUrl,
      loginSalt: config.loginSalt,
      websocketPath: config.websocketPath,
    });

    if (credentials.sso) {
      await bridge.call('connectWithSSO', {
        seed: credentials.seed,
        password: credentials.password ?? '',
        sessionToken: credentials.sessionToken,
      });
    } else {
      await bridge.call('connect', {
        username: credentials.username,
        password: credentials.password,
        sessionToken: credentials.sessionToken,
      });
    }

    // Cache local du dernier arbre pour garder `getDriveTree()` synchrone si besoin.
    let cachedTree = await bridge.call('getDriveTree');

    const session = {
      getDriveTree() {
        if (closed) throw new Error('Session is closed.');
        return cachedTree;
      },
      async refreshDriveTree() {
        cachedTree = await bridge.call('getDriveTree');
        return cachedTree;
      },
      async createFolder(path, name) {
        const res = await bridge.call('createFolder', { path, name });
        await session.refreshDriveTree();
        return res;
      },
      moveItem(fromPath, destinationPath) {
        return bridge.call('moveItem', { fromPath, destinationPath }).then(() => session.refreshDriveTree());
      },
      async deleteFile(path) {
        await bridge.call('deleteFile', { path });
        await session.refreshDriveTree();
      },
      async uploadFile(file, { name, path, onProgress, onPending } = {}) {
        const res = await bridge.call(
          'uploadFile',
          { file, name, path, handlePending: Boolean(onPending) },
          { onProgress, onPending },
        );
        await session.refreshDriveTree();
        return res;
      },
      downloadFile(path) {
        return bridge.call('downloadFile', { path });
      },
      close,
    };

    return session;
  } catch (err) {
    close();
    throw err;
  }
}