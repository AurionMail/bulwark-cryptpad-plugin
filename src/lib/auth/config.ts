import { originOf } from '../drive/paths.js';
import type { CryptPadConfig, PluginHostApi, RawConfigInput } from '../types.js';

// Réglages administrateur.

/**
 * `serverUrl` : où les frames du plugin joignent CryptPad. La CSP du webmail
 * n'autorise que sa propre origine, donc vide = l'origine de la frame.
 * `publicUrl` : l'adresse que voient les destinataires des liens.
 */
export async function cryptpadConfig(api: PluginHostApi): Promise<CryptPadConfig> {
  let config: RawConfigInput = {};
  try {
    config = (await api.config.get()) ?? {};
  } catch {
    /* valeurs par défaut */
  }
  const serverUrl = originOf(config.serverUrl) ?? globalThis.location?.origin ?? '';
  return {
    serverUrl,
    publicUrl: originOf(config.publicUrl) ?? serverUrl,
    loginSalt: config.loginSalt || undefined,
    websocketPath: config.websocketPath || undefined,
  };
}