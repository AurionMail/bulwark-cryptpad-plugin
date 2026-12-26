import { CpError } from './errors.js';
import { forgetPlaces } from './places.js';
import { closeSession, getSession, SIGNED_OUT_KEY } from './auth/session.js';
import type { CryptPadConnection, PluginHostApi, RememberedConnection } from './types.js';

// La connexion CryptPad du compte mail actif.

/** Dernier état connu, pour dessiner tout de suite. */
export const CONNECTION_KEY = 'connection';

export async function rememberedConnection(
  api: PluginHostApi,
): Promise<RememberedConnection | null> {
  try {
    const value = await api.storage.get<RememberedConnection>(CONNECTION_KEY);
    if (value?.connected === true && typeof value.conn?.origin === 'string') return value;
    if (value?.connected === false) return { connected: false };
  } catch {
    /* stockage bloqué */
  }
  return null;
}

async function remember(
  api: PluginHostApi,
  conn: CryptPadConnection | null,
): Promise<void> {
  try {
    await api.storage.set(
      CONNECTION_KEY,
      conn ? ({ connected: true, conn } satisfies RememberedConnection) : ({ connected: false } satisfies RememberedConnection),
    );
  } catch {
    /* stockage bloqué */
  }
}

/** La connexion, ou null s'il n'y a pas d'identifiants. */
export async function getConnection(api: PluginHostApi): Promise<CryptPadConnection | null> {
  try {
    const { config, user } = await getSession(api);
    const conn: CryptPadConnection = {
      origin: config.publicUrl,
      username: user,
      userId: user,
      displayName: '',
    };
    await remember(api, conn);
    return conn;
  } catch (err) {
    if (!(err instanceof CpError) || err.code !== 'not_connected') throw err;
    await remember(api, null);
    return null;
  }
}

/** « Se connecter » : lève la déconnexion volontaire. */
export async function allowConnection(api: PluginHostApi): Promise<void> {
  await api.storage.remove(SIGNED_OUT_KEY);
  closeSession();
}

export async function disconnect(api: PluginHostApi): Promise<void> {
  await api.storage.set(SIGNED_OUT_KEY, true);
  closeSession();
  await forgetPlaces(api);
  await remember(api, null);
}