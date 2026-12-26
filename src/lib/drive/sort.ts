import type { DriveEntry } from '../types.js';

/** Dossiers d'abord, puis par nom dans la langue de l'utilisateur. */
export function sortEntries(entries: Iterable<DriveEntry>, locale?: string): DriveEntry[] {
  const collator = new Intl.Collator(locale || undefined, { numeric: true, sensitivity: 'base' });
  return [...entries].sort((a, b) =>
    a.isFolder === b.isFolder ? collator.compare(a.name, b.name) : a.isFolder ? -1 : 1,
  );
}