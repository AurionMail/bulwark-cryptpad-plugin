import type { CryptPadAuthContext, CryptPadCredentials } from '../types.js';

// LE point de branchement de l'authentification CryptPad. C'est la seule
// fonction à modifier : tout le reste du plugin passe par elle.

/**
 * Les identifiants CryptPad du compte mail actif, ou null s'il n'y en a pas.
 * Appelée dans chaque frame du plugin (arrière-plan, page, dialogues) avant
 * d'ouvrir une session : elle doit être rapide et ne rien demander deux fois.
 */
export async function getCryptPadCredentials(
  _context: CryptPadAuthContext,
): Promise<CryptPadCredentials | null> {
  // TODO : placeholder tokens
  return {
    sso: true,
    seed: 'vm0zvj5iemz9nub3ccwqcztxaa0xpfmw',
    password: '521406b8c0fb0c8b57e9f1a804adf909f9963e2740fed0f4fe8d43c7818abef7',
    sessionToken: 'RecIFhifsiXi9LOKtBbu969sS3ZVPjqi',
  };
}