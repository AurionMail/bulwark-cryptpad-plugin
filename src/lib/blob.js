// Téléchargement et déchiffrement d'un fichier CryptPad (absent du SDK).
// Format : longueur des métadonnées (2 octets), métadonnées chiffrées, puis
// des blocs de 128 Kio + 16 ; le nonce part de zéro et s'incrémente.

import Crypto from 'chainpad-crypto';
import nacl from 'tweetnacl';
import { CpError } from './errors.js';

const CIPHER_CHUNK = 128 * 1024 + 16;

export function fileKey(href, password = '') {
  const match = /^\/file\/#\/2\/file\/([^/]+)\//.exec(href ?? '');
  if (!match) throw new CpError('unsupported');
  return Crypto.createFileCryptor2(match[1].replace(/-/g, '/'), password || undefined).cryptKey;
}

function increment(nonce) {
  for (let i = nonce.length - 1; i >= 0; i--) {
    if (nonce[i] !== 255) { nonce[i]++; return; }
    nonce[i] = 0;
  }
}

export function decryptBlob(bytes, key) {
  const nonce = new Uint8Array(24);
  const open = (box) => {
    const plain = nacl.secretbox.open(box, nonce, key);
    if (!plain) throw new CpError('bad_answer', { detail: 'decryption' });
    increment(nonce);
    return plain;
  };
  const metaLength = (bytes[0] << 8) | bytes[1];
  open(bytes.subarray(2, 2 + metaLength));
  const parts = [];
  for (let at = 2 + metaLength; at < bytes.length; at += CIPHER_CHUNK) parts.push(open(bytes.subarray(at, at + CIPHER_CHUNK)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

export async function downloadFile(serverUrl, entry, { signal, onProgress } = {}) {
  const key = fileKey(entry.href, entry.password);
  const res = await fetch(`${serverUrl}/blob/${entry.channel.slice(0, 2)}/${entry.channel}`, { signal });
  if (!res.ok) throw new CpError(res.status === 404 ? 'not_found' : 'server', { status: res.status });
  const out = decryptBlob(new Uint8Array(await res.arrayBuffer()), key);
  onProgress?.(out.byteLength, out.byteLength);
  return out;
}
