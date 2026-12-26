// Paths inside the user's CryptPad drive.
//
// A path is always absolute inside the user's files, "/" for the root,
// without a trailing slash: "/Documents/Invoices".

export interface BreadcrumbItem {
  name: string;
  path: string;
}

/** Clean up a path: one leading slash, no empty, "." or ".." segments. */
export function normalizePath(path: string | null | undefined): string {
  const out: string[] = [];
  for (const part of String(path ?? '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return '/' + out.join('/');
}

export function joinPath(...parts: Array<string | null | undefined>): string {
  return normalizePath(parts.map((p) => String(p ?? '')).join('/'));
}

export function parentPath(path: string): string {
  const p = normalizePath(path);
  if (p === '/') return '/';
  return p.slice(0, p.lastIndexOf('/')) || '/';
}

export function baseName(path: string): string {
  const p = normalizePath(path);
  return p === '/' ? '' : p.slice(p.lastIndexOf('/') + 1);
}

/** The folders from the root down to `path`, for a breadcrumb. */
export function breadcrumb(path: string): BreadcrumbItem[] {
  const p = normalizePath(path);
  const crumbs: BreadcrumbItem[] = [{ name: '', path: '/' }];
  if (p === '/') return crumbs;
  let acc = '';
  for (const part of p.slice(1).split('/')) {
    acc += '/' + part;
    crumbs.push({ name: part, path: acc });
  }
  return crumbs;
}

/** Names are kept under 250 bytes; this leaves room for " (2)". */
const MAX_NAME_BYTES = 240;
const encoder = new TextEncoder();
const byteLength = (s: string): number => encoder.encode(s).length;

/** `name` within MAX_NAME_BYTES, cut before its extension and between whole characters. */
function shortenName(name: string): string {
  if (byteLength(name) <= MAX_NAME_BYTES) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && byteLength(name.slice(dot)) <= 20 ? name.slice(dot) : '';
  let room = MAX_NAME_BYTES - byteLength(ext);
  let stem = '';
  for (const char of name.slice(0, name.length - ext.length)) {
    room -= byteLength(char);
    if (room < 0) break;
    stem += char;
  }
  return stem.trimEnd() + ext;
}

/** A clean file name: no slashes, no control characters, not empty, not too long. */
export function sanitizeFileName(name: string | null | undefined, fallback = 'file'): string {
  const cleaned = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .replace(/[:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+/, '')
    .trim();
  return shortenName(cleaned) || fallback;
}

/** `name`, or "name (2).ext", "name (3).ext", ... if it is already taken. */
export function uniqueName(name: string, taken: Iterable<string> | null | undefined): string {
  const used = new Set([...(taken ?? [])].map((n) => String(n).toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; n < 10000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

/** The upload folder for today: base, or base/YYYY-MM-DD with the "date" layout. */
export function uploadFolder(
  base: string | null | undefined,
  layout: string | null | undefined,
  date = new Date(),
): string {
  const root = normalizePath(base || 'Mail attachments');
  if (layout !== 'date') return root;
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return joinPath(root, day);
}

/** The origin of a URL the user or admin typed, adding https:// if missing; null if invalid. */
export function originOf(value: string | null | undefined): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}