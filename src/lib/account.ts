// How the plugin names the connected CryptPad account. It is whoever was
// signed in on CryptPad's page when the user connected, which can be a
// different person than the mail account, so the text names CryptPad and
// both the display name and the login.

import { hostOf } from './format.js';
import type { CryptPadConnection, TranslateFn } from './types.js';

/** "Alice Example (alice)", or just one of them when they are the same or one is missing. */
export function accountName(conn: Partial<CryptPadConnection> | null | undefined): string {
  const name = String(conn?.displayName ?? '').trim();
  const login = String(conn?.userId ?? '').trim() || String(conn?.username ?? '').trim();
  if (name && login && name.toLowerCase() !== login.toLowerCase()) return `${name} (${login})`;
  return name || login;
}

/** "Connected to CryptPad at cloud.example.com as Alice Example (alice)". */
export function connectedText(
  t: TranslateFn,
  conn: Partial<CryptPadConnection> | null | undefined,
): string {
  return t('connect.account', { host: hostOf(conn?.origin), user: accountName(conn) });
}