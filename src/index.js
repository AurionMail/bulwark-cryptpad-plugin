// CryptPad for Bulwark Mail.
//
// The background part registers actions and hooks; each slot is a React
// component in its own iframe. CryptPad is end-to-end encrypted: each frame
// talks to it directly through the SDK (privileged tier).

import { setApi } from './lib/host.js';
import { closeSession } from './lib/session.js';
import { errorText, isSwitched } from './lib/errors.js';
import { noteLogin, ownApi } from './lib/login.js';
import { offerLargeUpload } from './lib/offload.js';
import { emlName } from './lib/save.js';
import { applyPickerResult } from './lib/picker-result.js';
import { SettingsSection } from './ui/settings-section.js';
import { PluginDialog } from './ui/dialog.js';
import { FilesPage } from './ui/files-page.js';

let bg = null;

/** The buttons and menu entries the host draws for the plugin. */
export async function registerActions(api) {
  const t = api.i18n.t;
  await api.ui.setActions('attachment-menu', [{ id: 'save-attachment', label: t('save.attachmentAction'), icon: 'cloud-upload', static: true }]);
  await api.ui.setActions('reader-actions', [{ id: 'save-message', label: t('save.messageAction'), icon: 'cloud-upload', order: 200, static: true }]);
  await api.ui.setActions('composer-attach-menu', [{ id: 'from-cryptpad', label: t('composer.attachMenu'), icon: 'cloud', static: true }]);
  await api.ui.setPages([{ id: 'files', title: t('page.title'), icon: 'cloud' }]);
}


export async function activate(api) {
  await noteLogin(api);
  bg = api;
  setApi(api);
  await registerActions(api).catch((err) => api.log.warn('setActions failed', err));
  api.i18n.onLocaleChange(() => { void registerActions(api).catch(() => {}); });
}

/**
 * "From CryptPad" in the composer's Attach menu: the picker attaches the
 * chosen files to that composer (its composerId goes to the dialog) or
 * hands back share links, which go into the block of files at its end.
 */
export async function attachFromCryptPad(api, composerId) {
  if (typeof composerId !== 'string' || !composerId) return { attached: 0, links: 0 };
  const result = await api.ui.openDialog({
    title: api.i18n.t('picker.title'),
    slot: 'plugin-dialog',
    extraProps: { view: 'picker', composerId },
    width: 760,
  });
  return applyPickerResult(api, result, composerId);
}

/**
 * Host-drawn entries: "From CryptPad" in the Attach menu, and "Save to
 * CryptPad" on an attachment or a message (ask for a folder, save, say where).
 */
export async function onAction(api, { surface, actionId, context } = {}) {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-cryptpad') {
    await attachFromCryptPad(api, context?.composerId);
    return;
  }
  // Set when the message isn't in the user's own account.
  const account = context?.accountId ? { accountId: context.accountId } : {};
  let props;
  if (surface === 'attachment-menu' && actionId === 'save-attachment') {
    if (!context?.emailId || !context?.blobId) return;
    props = { kind: 'attachment', emailId: context.emailId, ...account, blobId: context.blobId, name: context.name || 'attachment', size: Number(context.size) || 0 };
  } else if (surface === 'reader-actions' && actionId === 'save-message') {
    if (!context?.emailId) return;
    const email = await api.email.get(context.emailId, ...Object.values(account)).catch(() => null);
    props = { kind: 'message', emailId: context.emailId, ...account, name: emlName(email?.subject), size: 0 };
  } else {
    return;
  }
  const title = props.kind === 'message' ? t('save.titleMessage') : t('save.titleAttachment', { name: props.name });
  const result = await api.ui.openDialog({ title, slot: 'plugin-dialog', extraProps: { view: 'save', ...props }, width: 640 });
  if (result && typeof result.path === 'string') api.toast.success(t('save.saved', { path: result.path }));
}

export const hooks = {
  onAction: async (payload) => {
    if (!bg) return undefined;
    try {
      return await onAction(ownApi(bg), payload);
    } catch (err) {
      if (!isSwitched(err)) throw err;
      bg.toast.error(errorText(bg.i18n.t, err));
      return undefined;
    }
  },
  onAccountSwitch: async () => {
    if (!bg) return;
    closeSession();
    await noteLogin(bg, { switched: true });
  },
  onBeforeBlobUpload: (fileId, info) => (bg ? offerLargeUpload(bg, fileId, info) : undefined),
  onUninstall: async () => { closeSession(); },
};

export const slots = {
  'settings-section': { component: SettingsSection, placeholderHeight: 64 },
  'plugin-dialog': { component: PluginDialog },
  // The page draws the folder seen last at once, then refreshes it.
  'app-page': { component: FilesPage, placeholderHeight: 600 },
};
