# CryptPad pour Bulwark Mail

Joindre des fichiers depuis CryptPad, envoyer les gros fichiers en liens,
enregistrer pièces jointes et messages dans le drive.

## Authentification

Une seule fonction à compléter : `getCryptPadCredentials` dans
`src/lib/auth.js`. Tant qu'elle renvoie `null`, le plugin reste « non connecté ».

## Déploiement

Le SDK fait ses propres requêtes et ouvre un WebSocket. Bulwark l'interdit aux
plugins standard, et limite même les plugins `privileged` à l'origine du webmail.
Il faut donc :

1. Installer le plugin **depuis l'administration** (tier `privileged`,
   permission `crypto:full`, bundle signé).
2. Exposer CryptPad sous l'origine du webmail (ou du domaine des plugins si
   `PLUGIN_FRAME_SUBDOMAIN` est utilisé) : `= /api/auth/` (correspondance
   exacte, le reste de `/api/auth/` appartient au webmail), `/block/`, `/blob/`,
   `/upload-blob/`, `/cryptpad_websocket` (avec `Upgrade`).
3. Renseigner `publicUrl`, l'adresse de CryptPad utilisée dans les liens.

## Différences avec la version Nextcloud

- Liens sans mot de passe ni expiration : la clé est dans le lien. Retirer un
  fichier du drive ne garantit pas que le lien cesse de fonctionner.
- Pas de reprise d'envoi, fichiers entiers en mémoire.
- Tailles inconnues dans le drive.
- Seuls les fichiers du drive personnel sont listés (pas les documents, ni les
  dossiers partagés, ni les équipes).
- Pas de réunions Talk.

## Développement

`npm install && npm test && npm run build` produit `cryptpad.zip`.
