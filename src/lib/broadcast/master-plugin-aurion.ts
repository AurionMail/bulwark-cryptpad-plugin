export const CHANNEL_NAME = 'aurion-session-bus';

const AURION_HOST_PROP = '__aurionSessionHost';
const AURION_HOST_METHODS = ['setMasterPass', 'getMasterPass', 'clearMasterPass'] as const;

export interface CachedAttachment {
  dataUrl: string;
  name: string;
}

interface AurionSessionHost {
  setMasterPass(masterPass: string): void;
  getMasterPass(): string | undefined;
  clearMasterPass(): void;
  clearAllMessageCache(accountId?: string): Promise<void>;
  getCryptpadSession(): Promise<{ ssoSeed: string; password: string; token: string; username: string } | undefined>;
  launchCryptpadSession(initAccount?: boolean): Promise<void>;
  addAttachmentToCache(emailId: string, dataUrl: string, name: string): void;
  getAttachmentFromCache(emailId: string, name: string): CachedAttachment | undefined;
  clearAllAttachmentsCache(): Promise<void>;
}


function findAurionSessionHost(): AurionSessionHost | null {
  let frames: any;
  try {
    frames = (globalThis as any).parent?.frames;
  } catch {
    return null;
  }

  const count = Number(frames?.length) || 0;
  for (let i = 0; i < count; i++) {
    try {
      const candidate = frames[i]?.[AURION_HOST_PROP];
      if (candidate && AURION_HOST_METHODS.every((name) => typeof candidate[name] === 'function')) {
        return candidate as AurionSessionHost;
      }
    } catch {
    }
  }
  return null;
}


export async function getAttachmentFromCache(
  emailId: string,
  name: string
): Promise<CachedAttachment | undefined> {
  const host = findAurionSessionHost();
  if (!host) {
    console.error('[pgp-aurion-plugin] Failed to find PGP session host in parent frames');
    return undefined;
  }

  try {
    return host.getAttachmentFromCache(emailId, name);
  } catch (err) {
    console.error('[pgp-aurion-plugin] Failed to get attachment from cache:', err);
    return undefined;
  }
}

export async function clearAllAttachmentsCache(): Promise<void> {
  const host = findAurionSessionHost();
  if (!host) {
    console.error('[pgp-aurion-plugin] Failed to find PGP session host in parent frames');
    return;
  }

  try {
    await host.clearAllAttachmentsCache();
  } catch (err) {
    console.error('[pgp-aurion-plugin] Failed to clear attachments cache:', err);
  }
}

export async function openCryptpadSession(initAccount: boolean = false): Promise<void> {
  const host = findAurionSessionHost();
  if (!host) {
    console.error('[pgp-aurion-plugin] Failed to find PGP session host in parent frames');
    return undefined;
}

  try {
    return await host.launchCryptpadSession(initAccount);
  } catch (err) {
    console.error('[pgp-aurion-plugin] Failed to launch Cryptpad session by master plugin:', err);
    return undefined;
  }
}

export async function getCryptpadSession(): Promise<{ ssoSeed: string; password: string; token: string; username: string } | undefined> {
  const host = findAurionSessionHost();
  if (!host) {
    console.error('[pgp-aurion-plugin] Failed to find PGP session host in parent frames');
    return undefined;
  }

  try {
    return await host.getCryptpadSession();
  } catch (err) {
    console.error('[pgp-aurion-plugin] Failed to get Cryptpad session by master plugin:', err);
    return undefined;
  }
}