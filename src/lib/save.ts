// Saving mail to CryptPad: one attachment, or the whole message as .eml.

import { getAttachmentFromCache } from './broadcast/master-plugin-aurion.js';
import type { CryptPadClient, UploadOptions } from './client.js';
import { joinPath, sanitizeFileName, uniqueName } from './drive/paths.js';
import type { PluginHostApi } from './types.js';
import { uploadFile } from './upload.js';

export const SAVE_FOLDER_KEY = 'saveFolder';

export interface SaveUploadOptions extends UploadOptions {
  path?: string;
  onPath?: (plannedPath: string) => void;
}

export interface SaveAttachmentInput {
  emailId: string;
  accountId?: string;
  blobId?: string;
  name?: string;
}

export interface SaveMessageInput {
  emailId: string;
  accountId?: string;
  name?: string;
}

/** Where an upload goes: the folder (made if missing) and a free name in it. */
export async function planUpload(
  client: CryptPadClient,
  folder: string,
  name: string,
): Promise<string> {
  await client.mkdirp(folder);
  const taken = await client.names(folder);
  return joinPath(folder, uniqueName(sanitizeFileName(name), taken));
}

/**
 * Upload into `folder` under a free name, or to `path` when an upload goes
 * on. A name another file took meanwhile is passed over. `onPath` hears
 * where the file goes. Resolves to that path.
 */
export async function uploadInto(
  api: PluginHostApi,
  client: CryptPadClient,
  file: File | Blob,
  folder: string,
  name: string,
  { path, onPath, ...opts }: SaveUploadOptions = {},
): Promise<string> {
  const plan = async (): Promise<string> => {
    const planned = await planUpload(client, folder, name);
    onPath?.(planned);
    return planned;
  };
  const done = await uploadFile(api, client, file, path ?? (await plan()), {
    ...opts,
    nextPath: plan,
  });
  return done.path;
}

/** A file name for a message: its subject, or "message", plus .eml. */
export function emlName(subject: string | null | undefined): string {
  const short = [...String(subject ?? '').replace(/\s+/g, ' ').trim()].slice(0, 120).join('');
  return sanitizeFileName(`${sanitizeFileName(short, 'message')}.eml`);
}

/** A message in a team or shared mailbox is read from that account. */
const accountArgs = (accountId?: string): [string] | [] => (accountId ? [accountId] : []);

/** Save one attachment of a message. Resolves to the path in CryptPad. */
export async function saveAttachment(
  api: PluginHostApi,
  client: CryptPadClient,
  { emailId, accountId, blobId, name }: SaveAttachmentInput,
  folder: string,
  { onProgress, signal }: UploadOptions = {},
): Promise<string> {
  const getAttachment = api.email?.getAttachment;
  if (!getAttachment) throw new Error('email.getAttachment is unavailable');
  let blob: Blob;
  if(blobId){
      const data = await getAttachment(emailId, blobId, ...accountArgs(accountId));
       const Tempblob = new Blob([data.data], { type: data.type || 'application/octet-stream' });
       blob = Object.assign(Tempblob, { name: data.name });
  }else if(name){
    const resp = await getAttachmentFromCache(emailId, name);
    if (!resp) throw new Error('attachment not found in cache');
    const binaryData = atob(resp.dataUrl.split(',')[1]);
    const array = new Uint8Array(binaryData.length);
    for (let i = 0; i < binaryData.length; i++) {
      array[i] = binaryData.charCodeAt(i);
    }
    const data = {
      data: array,
      type: resp.dataUrl.split(';')[0].split(':')[1],
      name: resp.name,
    };
    const Tempblob = new Blob([data.data], { type: data.type || 'application/octet-stream' });
    blob = Object.assign(Tempblob, { name: data.name });
  }else{
    throw new Error('either blobId or name must be provided');
  }
  return uploadInto(api, client, blob, folder, name || 'attachment', {
    onProgress,
    signal,
  });
}

/** Save the message's source as an .eml file. Resolves to the path in CryptPad. */
export async function saveMessage(
  api: PluginHostApi,
  client: CryptPadClient,
  { emailId, accountId, name }: SaveMessageInput,
  folder: string,
  { onProgress, signal }: UploadOptions = {},
): Promise<string> {
  const getRaw = api.email?.getRaw;
  if (!getRaw) throw new Error('email.getRaw is unavailable');
  const raw = await getRaw(emailId, ...accountArgs(accountId));
  const blob = new Blob([raw], { type: 'message/rfc822' });
  return uploadInto(api, client, blob, folder, name || 'message.eml', { onProgress, signal });
}