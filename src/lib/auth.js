// LE point de branchement de l'authentification CryptPad. C'est la seule
// fonction à modifier : tout le reste du plugin passe par elle.

/**
 * Les identifiants CryptPad du compte mail actif, ou null s'il n'y en a pas.
 * Appelée dans chaque frame du plugin (arrière-plan, page, dialogues) avant
 * d'ouvrir une session : elle doit être rapide et ne rien demander deux fois.
 *
 * Formes acceptées :
 *   { username, password, sessionToken? }            compte classique
 *   { sso: true, seed, password?, sessionToken? }    compte SSO
 * Ajouter `label` pour choisir le nom affiché (obligatoire en pratique en SSO :
 * le seed est secret et n'est jamais affiché ni stocké).
 *
 * @param {{ api: object, serverUrl: string }} context
 */
export async function getCryptPadCredentials({ api, serverUrl }) {
  // TODO : brancher ici l'obtention des identifiants.
  return null;
}
