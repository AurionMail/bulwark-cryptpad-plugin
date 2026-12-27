// Actions of the Files page that don't need React: download a file to the
// computer, attach it to a new message, upload with resume.

import type { CryptPadClient, UploadOptions } from './client.js';
import { CpError, errorFromException, mailError } from './errors.js';
import { joinPath, sanitizeFileName } from './drive/paths.js';
import type { DriveEntry, PluginHostApi } from './types.js';
import { fileBlobToBytes } from './utils.js';
import { encryptFileByMasterPlugin } from './broadcast/master-plugin-main.js';

// What the host refuses to hand out from a plugin (see ui.downloadFile).
const BLOCKED_EXT = new Set([
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'hta', 'jar',
  'lnk', 'app', 'dmg', 'pkg', 'sh', 'command', 'html', 'htm', 'xhtml', 'shtml', 'svg', 'mhtml', 'xml',
]);
const BLOCKED_TYPE =
  /^(text\/html|application\/xhtml|image\/svg|application\/(x-)?javascript|text\/javascript|application\/x-msdownload|application\/xml|text\/xml)/i;

type DownloadableClient = CryptPadClient & {
  download(entry: DriveEntry, options?: UploadOptions): Promise<File>;
};

const CRYPTPAD_BLOCKED_EXT = new Set([
  '.cryptpad.odt',
  '.cryptpad.db',
  '.cryptpad.svg',
  '.cryptpad.txt',
  '.cryptpad.ods',
]);

function hasBlockedCryptPadExt(name: string): boolean {
  const lower = name.trim().toLowerCase();
  for (const ext of CRYPTPAD_BLOCKED_EXT) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/** Whether the webmail lets a plugin hand this file to the user as a download. */
export function canDownload(entry: Partial<DriveEntry> | null | undefined): boolean {
  const name = String(entry?.name ?? '');
  if (hasBlockedCryptPadExt(name)) return false;

  const lastDot = name.lastIndexOf('.');
  const ext = lastDot >= 0 ? name.slice(lastDot + 1).toLowerCase() : '';
  return !BLOCKED_EXT.has(ext) && !BLOCKED_TYPE.test(entry?.type ?? '');
}

/** Download a file from CryptPad to the user's computer. */
export async function downloadToComputer(
  api: PluginHostApi,
  client: DownloadableClient,
  entry: DriveEntry,
  { onProgress, signal }: UploadOptions = {},
): Promise<void> {
  if (!canDownload(entry)) throw new CpError('forbidden', { detail: 'file type' });

  const fileOrBytes = await client.download(entry, { onProgress, signal });
  const contentType = entry.type || 'application/octet-stream';

  const content = await fileBlobToBytes(fileOrBytes);

  try {
    await api.ui.downloadFile({
      content,
      filename: entry.name,
      contentType,
    });
  } catch (err) {
    throw errorFromException(err, signal);
  }
}

/** Open the composer with the file attached. */
export async function attachToNewMessage(
  api: PluginHostApi,
  client: DownloadableClient,
  entry: DriveEntry,
  { onProgress, signal }: UploadOptions = {},
): Promise<unknown> {
  const file = await encryptFileByMasterPlugin(await client.download(entry, { onProgress, signal }));
  const type = entry.type || 'application/octet-stream';
  if (!file) throw new Error('encrypt_failed for ' + entry.name);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer.slice(0));
  if(typeof bytes === 'string') return;
  let blob;
  try {
    // we need to encrypt first before sending to the mail server
    blob = await api.jmap.uploadBlob(bytes, entry.name, type);
  } catch (err) {
    throw mailError(err, signal);
  }
  return api.compose.open({
    attachments: [
      {
        blobId: blob.blobId,
        name: entry.name,
        type: blob.type || type,
        size: blob.size ?? bytes.byteLength,
      },
    ],
  });
}

/**
 * Ask for a name in the host's prompt and make that folder in `path`.
 * Resolves to the new folder's path, or null when the user cancelled.
 */
export async function createFolder(
  api: PluginHostApi,
  client: Pick<CryptPadClient, 'mkdir'>,
  path: string,
): Promise<string | null> {
  const t = api.i18n.t;
  const answer = await api.ui.prompt({
    title: t('save.newFolder'),
    confirmLabel: t('save.create'),
    cancelLabel: t('common.cancel'),
    fields: [
      {
        name: 'name',
        label: t('save.folderName'),
        placeholder: t('save.folderName'),
        required: true,
      },
    ],
  });
  const clean = sanitizeFileName(answer?.name ?? '', '');
  if (!clean) return null;
  const target = joinPath(path, clean);
  await client.mkdir(target);
  return target;
}