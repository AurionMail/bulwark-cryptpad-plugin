// Envoi dans le drive. CryptPad n'a pas de reprise : un nouvel essai repart de zéro.

import type { CryptPadClient, UploadOptions } from './client.js';
import type { PluginHostApi } from './types.js';

export interface UploadIntoOptions extends UploadOptions {
  nextPath?: (currentPath: string) => Promise<string>;
}

/**
 * Envoie `file` à `destPath`. Si le nom est pris, `nextPath` en donne un autre.
 * Résout vers { path }.
 */
export async function uploadFile(
  _api: PluginHostApi,
  client: CryptPadClient,
  file: File | Blob,
  destPath: string,
  { nextPath, onProgress, signal }: UploadIntoOptions = {},
): Promise<{ path: string }> {
  const path = nextPath && (await client.stat(destPath)) ? await nextPath(destPath) : destPath;
  await client.upload(path, file, { onProgress, signal });
  onProgress?.(file.size, file.size);
  return { path };
}