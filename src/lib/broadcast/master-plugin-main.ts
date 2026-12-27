const SESSION_HOST_PROP = '__pgpSessionHost';
const SESSION_HOST_METHODS = [
  'setKey',
  'isUnlocked',
  'initIndex',
  'updateIndexEntry',
  'getCustomSecret',
  'addCustomSecret',
  'encryptFile',
] as const;

interface PgpSessionHost {
  isUnlocked(keyId?: string): boolean;
  getCustomSecret(salt: string, accountId: string): Promise<{ secret: string | null; data?: unknown }>;
  addCustomSecret(salt: string, accountId: string, data: unknown): Promise<boolean>;
  encryptFile(file: File, accountId?: string): Promise<File>;
}

function findPgpSessionHost(): PgpSessionHost | null {
  let frames: any;
  try {
    frames = (globalThis as any).parent?.frames;
  } catch {
    return null;
  }

  const count = Number(frames?.length) || 0;
  for (let i = 0; i < count; i++) {
    try {
      const candidate = frames[i]?.[SESSION_HOST_PROP];
      if (candidate && SESSION_HOST_METHODS.every((name) => typeof candidate[name] === 'function')) {
        return candidate as PgpSessionHost;
      }
    } catch {
      
    }
  }
  return null;
}

export async function encryptFileByMasterPlugin(file: File): Promise<File | undefined> {
  const host = findPgpSessionHost();
  if (!host) {
    console.error('[pgp-master-plugin] Failed to find PGP session host in parent frames');
    return undefined;
}

  try {
    return await host.encryptFile(file);
  } catch (err) {
    console.error('[pgp-calendar-plugin] Failed to encrypt file by master plugin:', err);
    return undefined;
  }
}