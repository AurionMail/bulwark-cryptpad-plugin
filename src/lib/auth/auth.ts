import { getCryptpadSession } from '../broadcast/master-plugin-aurion.js';
import type {  CryptPadCredentials } from '../types.js';

export async function getCryptPadCredentials(): Promise<CryptPadCredentials | null> {
  const cred = await getCryptpadSession();
  if (!cred) {
    return null;
  }
  return {
    sso: true,
    seed: cred.ssoSeed,
    password: cred.password,
    sessionToken: cred.token,
    username: cred.username,
  };
}