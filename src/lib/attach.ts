// Files picked in CryptPad end up in the message either as real
// attachments (downloaded, uploaded to the mail server, handed to the
// composer) or as share links.

import { ShareAccessMode } from '../ui/browser.js';
import { encryptFileByMasterPlugin } from './broadcast/master-plugin-main.js';
import type { CryptPadClient, UploadOptions } from './client.js';
import { CpError, mailError } from './errors.js';
import type { AttachmentPayload, DriveEntry, PluginHostApi } from './types.js';
import { fileBlobToBytes } from './utils.js';

function randomId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export interface AttachProgress {
  index: number;
  count: number;
  name: string;
  loaded: number;
  total: number;
}

export interface AttachEntriesOptions {
  onAttach: (payload: AttachmentPayload) => boolean | Promise<boolean>;
  onProgress?: (progress: AttachProgress) => void;
  signal?: AbortSignal;
}

export interface ShareEntryResult {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
}

type DownloadableClient = CryptPadClient & {
  download(entry: DriveEntry, options?: UploadOptions): Promise<File>;
};

/**
 * Download each file and attach it. `onAttach` is the composer's callback
 * (resolves false when the composer refuses, e.g. the message would get too
 * big). Resolves to the names attached; stops at the first problem.
 */
export async function attachEntries(
  api: PluginHostApi,
  client: DownloadableClient,
  entries: DriveEntry[],
  { onAttach, onProgress, signal }: AttachEntriesOptions,
): Promise<string[]> {
  const attached: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (signal?.aborted) throw new CpError('cancelled');
    const report = (loaded: number, total?: number): void => {
      onProgress?.({
        index: i,
        count: entries.length,
        name: entry.name,
        loaded,
        total: total || entry.size || 0,
      });
    };
    report(0, entry.size);
    const file = await encryptFileByMasterPlugin(await client.download(entry, { signal, onProgress: report }));
    if (!file) throw new Error('encrypt_failed for ' + entry.name);
    if (signal?.aborted) throw new CpError('cancelled');
    const type = entry.type || 'application/octet-stream';
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer.slice(0));
    let blob;
    try {
      if (typeof bytes === 'string') throw new Error('fileBlobToBytes returned string');
      blob = await api.jmap.uploadBlob(bytes, entry.name, type);
    } catch (err) {
      throw mailError(err, signal);
    }
    const ok = await onAttach({
      blobId: blob.blobId,
      name: entry.name,
      type: blob.type || type,
      size: blob.size ?? bytes.byteLength,
    });
    if (ok === false) throw new CpError('attach_refused', { detail: entry.name });
    attached.push(entry.name);
  }
  return attached;
}

/** A link per file. CryptPad links have neither password nor expiry. */
export async function shareEntries(
  client: Pick<CryptPadClient, 'share'>,
  entries: DriveEntry[],
   modesByPath:  {[k: string]: ShareAccessMode},
  { signal }: { signal?: AbortSignal } = {},
): Promise<ShareEntryResult[]> {
  const links: ShareEntryResult[] = [];
  for (const entry of entries) {
    // search for the mode for this entry, default to 'ro' if not found
    const ro = modesByPath[entry.path] === 'ro';
    if (signal?.aborted) throw new CpError('cancelled');
    const { url } = await client.share(entry.path, ro);
    links.push({
      id: randomId(),
      name: entry.name,
      type: entry.type ?? '',
      size: entry.size,
      url,
    });
  }
  return links;
}