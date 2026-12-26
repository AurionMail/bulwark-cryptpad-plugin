// Envoi dans le drive. CryptPad n'a pas de reprise : un nouvel essai repart de zéro.

/**
 * Envoie `file` à `destPath`. Si le nom est pris, `nextPath` en donne un autre.
 * Résout vers { path }.
 */
export async function uploadFile(api, client, file, destPath, { nextPath, onProgress, signal } = {}) {
  const path = nextPath && await client.stat(destPath) ? await nextPath(destPath) : destPath;
  await client.upload(path, file, { onProgress, signal });
  onProgress?.(file.size, file.size);
  return { path };
}
