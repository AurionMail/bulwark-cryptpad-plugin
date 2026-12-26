// Large attachments: uploaded to CryptPad and shared, while the user goes
// on writing. The webmail asks for each file before it uploads it
// (onBeforeBlobUpload), also for one its mail server is too small for, and
// shows how far it is on the attachment's chip.

import { createClient } from './client.js';
import { getConnection } from './connection.js';
import { CpError, isSwitched, switchedError } from './errors.js';
import { fileLink } from './links.js';
import { ownApi } from './login.js';
import { uploadFolder } from './paths.js';
import { uploadInto } from './save.js';
import { credentialsFor } from './session.js';
import { THEME } from './theme.js';

const MB = 1024 * 1024;

/** Whether the file gets the offer: from the size in the settings on, and always when it can't be mailed. */
export function wantsOffer(settings, file) {
  if (file?.tooLarge) return true;
  if (settings?.offerLargeUpload === false) return false;
  return (Number(file?.size) || 0) >= Math.max(1, Number(settings?.largeFileMb) || 10) * MB;
}

/**
 * Upload the file and share it. `done` keeps how far an earlier try got: the
 * place in CryptPad it chose, and the path once it is uploaded. Resolves to
 * the file link.
 */
export async function offloadFile(api, client, file, { onProgress, signal, done = {} }) {
  const settings = api.plugin.settings ?? {};
  const folder = uploadFolder(settings.uploadFolder, settings.folderLayout);
  done.path ??= await uploadInto(api, client, file, folder, file.name, {
    onProgress, signal, path: done.planned, onPath: (path) => { done.planned = path; },
  });
  if (signal?.aborted) throw new CpError('cancelled');
  const { url } = await client.share(done.path);
  return fileLink(api.i18n.t, { name: file.name, type: file.type, size: file.size, url }, api.i18n.getLocale());
}

/** The user took the file out: nothing of it stays in the drive. */
async function cleanUp(client, done) {
  if (done.path) await client.remove(done.path).catch(() => {});
}

const REPORT_EVERY_MS = 10_000;

/**
 * Tells the chip how far the upload is: per percent, and every ten seconds,
 * since a percent of a huge file takes long and the webmail gives up on a
 * plugin it hears nothing from. Stops the upload when the file was removed.
 */
export function progressTo(api, fileId, controller, now = Date.now) {
  let shown = -1;
  let last = 0;
  return (loaded, total) => {
    const percent = total ? Math.floor((loaded / total) * 100) : 0;
    if (percent === shown && now() - last < REPORT_EVERY_MS) return;
    shown = percent;
    last = now();
    api.upfiles.progress(fileId, loaded, total).then((wanted) => { if (wanted === false) controller.abort(); }, () => {});
  };
}

/**
 * What the user chose for the files added in one go, by the batch's id: one
 * question for all of them, and one account they go to. More files can come
 * while the first still upload.
 */
const choices = new Map();
const MAX_CHOICES = 50;

function ask(api, props) {
  return api.ui.openDialog({ title: api.i18n.t('offload.title'), slot: 'plugin-dialog', extraProps: { view: 'offload', ...props }, width: 560 });
}

function choiceFor(api, info) {
  const id = info.batch?.id;
  if (id && choices.has(id)) return choices.get(id).choice;
  const files = (info.batch?.files ?? [info]).filter((file) => wantsOffer(api.plugin.settings, file));
  const choice = ask(api, {
    files: files.map(({ name, size }) => ({ name, size })),
    limit: files.some((file) => file.tooLarge) ? info.limit || 0 : null,
  });
  if (id) {
    choices.set(id, { api, choice });
    if (choices.size > MAX_CHOICES) choices.delete(choices.keys().next().value);
  }
  return choice;
}

/** Without credentials there is nothing to offer. */
async function canOffer(api) {
  return !!(await credentialsFor(api));
}

/**
 * onBeforeBlobUpload. Undefined attaches the file as usual (or lets the
 * webmail refuse one that is too large). Closing the dialog leaves the file
 * out: an empty replacement makes the composer drop it. After a switch to
 * another mail account, whose CryptPad the file isn't for, it stays in the
 * message as one that failed, and a toast says why.
 */
export async function offerLargeUpload(api, fileId, info) {
  if (typeof fileId !== 'string' || !fileId || !info || !wantsOffer(api.plugin.settings, info)) return undefined;
  const asked = choices.get(info.batch?.id);
  const own = asked?.api ?? ownApi(api);
  const leftOut = { externalAttachment: true, html: '', text: '', fileId };
  try {
    if (!asked && !(await canOffer(own))) return undefined;
    return await offload(own, fileId, info, leftOut);
  } catch (err) {
    if (!isSwitched(err)) throw err;
    api.toast.error(api.i18n.t('offload.switched', { name: info.name }));
    // The composer refuses an empty list of links and marks the file as
    // failed: a Send that waits for it stops, and doesn't go without it.
    return { ...leftOut, links: [] };
  }
}

/** Ask, upload and share, with `api` for the account the file goes to. Throws switchedError() once that isn't the active one. */
async function offload(api, fileId, info, leftOut) {
  let choice = await choiceFor(api, info);
  const done = {};
  const controller = new AbortController();
  const onProgress = progressTo(api, fileId, controller);
  for (;;) {
    if (choice?.action === 'attach') return undefined;
    if (!(await api.isActive())) throw switchedError();
    if (choice?.action !== 'upload') return leftOut;
    let client = null;
    let file = null;
    try {
      file = await api.upfiles.get(fileId);
      if (!file) throw new CpError('not_found');
      const conn = await getConnection(api);
      if (!conn) throw new CpError('not_connected');
      client = createClient(api, conn);
      const link = await offloadFile(api, client, file, { onProgress, signal: controller.signal, done });
      return { ...leftOut, links: [link], service: THEME };
    } catch (err) {
      if (controller.signal.aborted) {
        if (client) await cleanUp(client, done);
        return leftOut;
      }
      if (!(await api.isActive())) throw switchedError();
      const problem = err instanceof CpError ? err : new CpError('unknown');
      // The file is gone from CryptPad: the next try uploads it again.
      if (problem.code === 'not_found') done.path = undefined;
      choice = await ask(api, {
        files: [{ name: info.name, size: info.size }],
        limit: info.tooLarge ? info.limit || 0 : null,
        problem: { code: problem.code, status: problem.status, detail: problem.detail },
      });
      if (choice?.action !== 'upload' && client) await cleanUp(client, done);
    }
  }
}
