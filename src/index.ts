// CryptPad for Bulwark Mail.
//
// The background part registers actions and hooks; each slot is a React
// component in its own iframe. CryptPad is end-to-end encrypted: each frame
// talks to it directly through the SDK (privileged tier).

import { errorText, isSwitched } from './lib/errors.js';
import { setApi } from './lib/host.js';
import { noteLogin, ownApi } from './lib/auth/login.js';
import { offerLargeUpload } from './lib/offload.js';
import { applyPickerResult, type PickerResultCounts } from './lib/picker-result.js';
import { emlName } from './lib/save.js';
import { closeSession, getSession, initSessionHost } from './lib/auth/session.js';
import type { ActionContextPayload, OffloadFileInfo, PluginHostApi } from './lib/types.js';
import { PluginDialog } from './ui/dialog.js';
import { FilesPage } from './ui/files-page.js';
import { SettingsSection } from './ui/settings-section.js';
import type { DialogResult } from './ui/types.js';

let bg: PluginHostApi | null = null;

/** The buttons and menu entries the host draws for the plugin. */
export async function registerActions(api: PluginHostApi): Promise<void> {
  const t = api.i18n.t;
  await api.ui.setActions?.('attachment-menu', [
    {
      id: 'save-attachment',
      label: t('save.attachmentAction'),
      icon: 'cloud-upload',
      static: true,
      acceptNoBlobId: true,
    },
  ]);
  await api.ui.setActions?.('reader-actions', [
    {
      id: 'save-message',
      label: t('save.messageAction'),
      icon: 'cloud-upload',
      order: 200,
      static: true,
    },
  ]);
  await api.ui.setActions?.('composer-attach-menu', [
    {
      id: 'from-cryptpad',
      label: t('composer.attachMenu'),
      icon: 'cloud',
      static: true,
    },
  ]);
  await api.ui.setPages?.([
    {
      id: 'files',
      title: t('page.title'),
      icon: 'cloud',
    },
  ]);
}

export async function activate(api: PluginHostApi): Promise<void> {
  await noteLogin(api);
  bg = api;
  setApi(api);
  initSessionHost(api);
  warmUp(api);
  await registerActions(api).catch((err: unknown) => api.log?.warn('setActions failed', err));
  api.i18n.onLocaleChange?.(() => {
    void registerActions(api).catch(() => {});
  });
}

/** Connects ahead of the first dialog, without holding up the caller. */
function warmUp(api: PluginHostApi): void {
  void getSession(api).catch((err: unknown) => api.log?.warn('CryptPad connection failed', err));
}

/**
 * "From CryptPad" in the composer's Attach menu: the picker attaches the
 * chosen files to that composer (its composerId goes to the dialog) or
 * hands back share links, which go into the block of files at its end.
 */
export async function attachFromCryptPad(
  api: PluginHostApi,
  composerId: string | undefined,
): Promise<PickerResultCounts> {
  if (typeof composerId !== 'string' || !composerId) return { attached: 0, links: 0 };
  const result = (await api.ui.openDialog?.({
    title: api.i18n.t('picker.title'),
    slot: 'plugin-dialog',
    extraProps: { view: 'picker', composerId },
    width: 760,
  })) as DialogResult | null | undefined;
  return applyPickerResult(api, result, composerId);
}

/**
 * Host-drawn entries: "From CryptPad" in the Attach menu, and "Save to
 * CryptPad" on an attachment or a message (ask for a folder, save, say where).
 */
export async function onAction(
  api: PluginHostApi,
  { surface, actionId, context }: ActionContextPayload = {},
): Promise<void> {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-cryptpad') {
    await attachFromCryptPad(api, context?.composerId);
    return;
  }

  // Set when the message isn't in the user's own account.
  const account = context?.accountId ? { accountId: context.accountId } : {};
  let props: Record<string, unknown> | undefined;

  if (surface === 'attachment-menu' && actionId === 'save-attachment') {
    if (!context?.emailId) return;
    props = {
      kind: 'attachment',
      emailId: context.emailId,
      ...account,
      blobId: context.blobId,
      name: context.name || 'attachment',
      size: Number(context.size) || 0,
    };
  } else if (surface === 'reader-actions' && actionId === 'save-message') {
    if (!context?.emailId) return;
    const email = await api.email?.get?.(context.emailId, context.accountId).catch(() => null);
    props = {
      kind: 'message',
      emailId: context.emailId,
      ...account,
      name: emlName(email?.subject),
      size: 0,
    };
  } else {
    return;
  }

  const title =
    props.kind === 'message'
      ? t('save.titleMessage')
      : t('save.titleAttachment', { name: String(props.name ?? '') });
  const result = (await api.ui.openDialog?.({
    title,
    slot: 'plugin-dialog',
    extraProps: { view: 'save', ...props },
    width: 640,
  })) as DialogResult | null | undefined;

  if (result && typeof result.path === 'string') {
    api.toast?.success(t('save.saved', { path: result.path }));
  }
}

export const hooks = {
  onAction: async (payload: ActionContextPayload): Promise<void> => {
    if (!bg) return undefined;
    try {
      return await onAction(ownApi(bg), payload);
    } catch (err) {
      if (!isSwitched(err)) throw err;
      bg.toast?.error(errorText(bg.i18n.t, err));
      return undefined;
    }
  },
  onAccountSwitch: async (): Promise<void> => {
    if (!bg) return;
    closeSession();
    await noteLogin(bg, { switched: true });
    warmUp(bg);
  },
  onBeforeBlobUpload: (fileId: string, info: OffloadFileInfo) =>
    bg ? offerLargeUpload(bg, fileId, info) : undefined,
  onUninstall: async (): Promise<void> => {
    closeSession();
  },
};

export const slots = {
  'settings-section': { component: SettingsSection, placeholderHeight: 64 },
  'plugin-dialog': { component: PluginDialog },
  // The page draws the folder seen last at once, then refreshes it.
  'app-page': { component: FilesPage, placeholderHeight: 600 },
};