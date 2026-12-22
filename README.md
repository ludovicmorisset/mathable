# Mathable — jeu de calcul en ligne
Version numérique non officielle du jeu de calcul Mathable : jouez en solo contre l’ordinateur, à deux sur le même écran, ou défiez vos amis en ligne. Découvrez aussi le **Problème du jour**, un défi quotidien déterministe avec un plateau légal et un chevalet dont toutes les tuiles peuvent être jouées. Ce projet indépendant n’est ni affilié à ni approuvé par l’éditeur du jeu original.

Projet Node.js/Express + Socket.IO + PostgreSQL, en français. Il propose des comptes vérifiés par e-mail, une liste d’amis, des parties en tour par tour ou en coups simultanés, ainsi que des problèmes quotidiens générés de façon reproductible et vérifiés par le moteur de règles. Les plateaux de jeu utilisent le sac de 106 tuiles, une grille 14×14 et les cases spéciales. Les règles partagées sont dans `public/game-rules.js` et le moteur serveur dans `server/src/game/rules.js`.

Ne publiez jamais de fichiers `.env`, identifiants, journaux ou sauvegardes contenant des données personnelles. `.env.example` ne contient que des valeurs fictives : remplacez-les localement avant tout déploiement.


## Captures et partage
Les captures d’écran sont contrôlées avant publication : elles ne doivent contenir ni compte réel, ni adresse e-mail, ni donnée personnelle.

Captures récentes de l’accueil, du jeu solo et de la page compte :

<details>
<summary>Afficher les captures d’écran</summary>

![Accueil Mathable](public/screenshots/home.png)

![Partie solo Mathable](public/screenshots/solo.png)

![Compte et amis Mathable](public/screenshots/account.png)

</details>

Les visuels de partage sont disponibles dans `public/share/` :

| Fichier | Dimensions | Usage conseillé |
| --- | --- | --- |
| `mathable-og.png` | 1200 × 630 | Open Graph, Facebook, LinkedIn, WhatsApp et messageries |
| `mathable-square.png` | 1080 × 1080 | Publications carrées et aperçus de profil |
| `mathable-story.png` | 1080 × 1920 | Stories et statuts verticaux |

Les quatre pages publiques déclarent les métadonnées Open Graph et Twitter et partagent le visuel `mathable-og.png`. Le favicon et le logo d’en-tête utilisent `public/mathable_logo.svg`; le fond du site vient de `public/mathable_back.png`.

## Installation
Copiez `.env.example` vers `.env`, configurez `DATABASE_URL` pour une base PostgreSQL locale, puis lancez `npm ci`, `npm test`, `npm run lint`, `npm run check:html-scripts` et `npm start`. Le serveur applique au démarrage les migrations SQL versionnées et enregistrées dans `schema_migrations`. Les nouvelles modifications de schéma doivent être ajoutées dans un nouveau fichier `server/migrations/NNN_description.sql` ; ne modifiez pas les migrations déjà déployées. Les limites anti-bruteforce par compte et par IP sont enregistrées dans PostgreSQL et partagées entre les instances. La migration `004_shared_ip_rate_limits.sql` crée leur table. En développement sans SMTP, le code de vérification est renvoyé au client local et ne doit pas être journalisé ni partagé.

Ouvrez `/account.html` pour créer un compte ou vous connecter. Les pseudos sont uniques; les comptes doivent être vérifiés par e-mail avant connexion. Ajoutez vos amis depuis leur pseudo, puis créez une invitation en mode tour par tour ou coups simultanés. Un joueur invité retrouve la partie depuis « Parties récentes » ou avec son code.

## Docker / VPS
Copiez `.env.example` vers `.env`, définissez un mot de passe PostgreSQL fort et unique, puis lancez `docker compose up -d --build`. Placez Nginx devant l'app, proxifiez `/socket.io/` avec `proxy_http_version 1.1`, `Upgrade` et `Connection`; activez HTTPS via Certbot/Let's Encrypt. Par défaut, Express ne fait confiance à aucun proxy : définissez `TRUST_PROXY` dans `.env` uniquement avec l'adresse/CIDR de votre proxy (par exemple `127.0.0.1,::1` ou `172.20.0.0/16`). Ne configurez jamais une valeur générale telle que `true` ou un nombre de sauts sans maîtriser tout le chemin réseau, sinon l'IP de limitation peut être falsifiée. Si Nginx et l'app sont dans des conteneurs, déterminez l'adresse/CIDR réellement vu par l'app avant de l'autoriser. Pour mettre à jour: sauvegarder PostgreSQL (`pg_dump`), `git pull`, `docker compose up -d --build`. Le volume `pgdata` conserve les données.

Variables Docker et limites de ressources: configurez-les dans `.env` (`PORT`, `DOCKER_NODE_ENV`, `TRUST_PROXY`, `POSTGRES_*`, `APP_*`, `DB_*`, `LOG_*`, `SMTP_*`). Compose transmet les paramètres PostgreSQL séparément pour prendre en charge les mots de passe contenant des caractères spéciaux. En local hors Docker, configurez `DATABASE_URL`. Sans SMTP en développement, le code de vérification est renvoyé au client local; ne partagez pas de captures ou réponses contenant ce code.

## Modes de jeu
- **Partie solo** (`/game.html`) : jouez contre l’ordinateur ou à deux sur le même écran.
- **Duel en ligne** (`/account.html`) : retrouvez vos amis et jouez en tour par tour ou en coups simultanés. Les coups sont validés par le serveur; en tour par tour, seul le joueur actif peut jouer.
- **Problème du jour** (`/daily.html`) : un défi commun à tous les joueurs pour une date UTC donnée. Le plateau de départ est assemblé par une suite de placements valides, et le chevalet est fourni avec un certificat de solution : les sept tuiles peuvent être jouées dans un ordre valide. Les coups sont vérifiés avec les règles partagées, le score est calculé en jeu, et le problème peut être recommencé. Aucun compte n’est requis.

Les règles, le sac et les cases spéciales partagés par le serveur et les interfaces navigateur viennent de `public/game-rules.js`; la validation serveur reste la référence pour les parties en ligne.
