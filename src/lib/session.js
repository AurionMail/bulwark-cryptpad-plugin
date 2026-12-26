// Une session CryptPad (via iframe proxy) par frame et par compte mail.

import { getCryptPadCredentials } from './auth.js';
import { cryptpadConfig } from './config.js';
import { CpError, errorFromException, switchedError } from './errors.js';
import { LOGIN_KEY } from './login.js';
import { openProxySession } from './proxy-session.js';

export const SIGNED_OUT_KEY = 'signedOut';
const CONNECT_TIMEOUT_MS = 45_000;

let current = null; // { login, promise }

export function closeSession() {
  const old = current;
  current = null;
  old?.promise.then(({ session }) => session.close(), () => {});
}

export async function credentialsFor(api) {
  if (await api.storage.get(SIGNED_OUT_KEY)) return null;
  const { serverUrl } = await cryptpadConfig(api);
  return getCryptPadCredentials({ api, serverUrl });
}

async function open(api) {
  const credentials = await credentialsFor(api);
  if (!credentials) throw new CpError('not_connected');
  const config = await cryptpadConfig(api);

  const controller = new AbortController();
  const connecting = openProxySession({ config, credentials, signal: controller.signal });

  let timer;
  let late = false;
  connecting.then((s) => { if (late) s.close(); }, () => {});

  try {
    const session = await Promise.race([
      connecting,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          late = true;
          controller.abort();
          reject(new CpError('timeout'));
        }, CONNECT_TIMEOUT_MS);
      }),
    ]);
    return { session, config, user: credentials.label || credentials.username || 'SSO', uploads: Promise.resolve() };
  } catch (err) {
    throw errorFromException(err);
  } finally {
    clearTimeout(timer);
  }
}

/** La session du compte actif : { session, config, user, uploads }. */
export async function getSession(api) {
  if (api.isActive && !(await api.isActive())) throw switchedError();
  const login = (await api.storage.get(LOGIN_KEY))?.id ?? null;
  if (current && current.login !== login) closeSession();
  if (!current) {
    const mine = { login, promise: open(api) };
    current = mine;
    mine.promise.catch(() => { if (current === mine) current = null; });
  }
  return current.promise;
}
