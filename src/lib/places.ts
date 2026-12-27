// The folders this browser remembers for the connected account: the listings
// seen last, so a folder draws at once and refreshes (`listing:<path>`), and
// where the picker and Save to CryptPad were. Disconnecting forgets them.

import { SAVE_FOLDER_KEY } from './save.js';
import type { DriveEntry, PluginHostApi } from './types.js';

export const PICKER_FOLDER_KEY = 'pickerPath';
const LISTING_PREFIX = 'listing:';
const LISTING_INDEX = 'listings';
const MAX_LISTINGS = 12;
const MAX_ENTRIES = 300;

interface StoredListing {
  origin: string;
  userId: string;
  entries: DriveEntry[];
}
//1. TODO Replace this by asking a RAM or remove.
//Le mieux est de suppr cette partie car si on fait le système avec un unique ws dans la frame background, la réponse sera instantannée normalementt.
//2. Faire le système à choix pour les documents (choix du lien lecteur / éctriture) pour les fichiers générés par cryptpad
//3. erreur d'envoie quand on met des liens de fichiers cryptpad dans le mail (ex: https://cryptpad.fr/drive/#/2/drive/file/0f7e3d8c-9b6a-4f5e-9f1e-0f7e3d8c9b6a/README.md)
type AccountScope = { origin: string; userId: string };

async function listedPaths(api: PluginHostApi): Promise<string[]> {
  const index = await api.storage.get<unknown>(LISTING_INDEX);
  return Array.isArray(index) ? index.filter((p): p is string => typeof p === 'string') : [];
}

/** The entries of a folder as this account saw them last, or null. */
export async function readListing(
  api: PluginHostApi,
  { origin, userId }: AccountScope,
  path: string,
): Promise<DriveEntry[] | null> {
  try {
    const value = await api.storage.get<StoredListing>(LISTING_PREFIX + path);
    if (value && value.origin === origin && value.userId === userId && Array.isArray(value.entries)) {
      return value.entries;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeListing(
  api: PluginHostApi,
  { origin, userId }: AccountScope,
  path: string,
  entries: DriveEntry[],
): Promise<void> {
  try {
    const payload: StoredListing = { origin, userId, entries: entries.slice(0, MAX_ENTRIES) };
    await api.storage.set(LISTING_PREFIX + path, payload);
    const next = [path, ...(await listedPaths(api)).filter((p) => p !== path)];
    for (const old of next.slice(MAX_LISTINGS)) await api.storage.remove(LISTING_PREFIX + old);
    await api.storage.set(LISTING_INDEX, next.slice(0, MAX_LISTINGS));
  } catch {
    /* storage blocked or full: the next visit loads as before */
  }
}

export async function forgetPlaces(api: PluginHostApi): Promise<void> {
  try {
    for (const path of await listedPaths(api)) await api.storage.remove(LISTING_PREFIX + path);
    for (const key of [LISTING_INDEX, PICKER_FOLDER_KEY, SAVE_FOLDER_KEY]) await api.storage.remove(key);
  } catch {
    /* storage blocked: nothing was kept */
  }
}