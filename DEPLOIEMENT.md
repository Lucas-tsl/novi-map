# Mettre la ville en ligne

La ville est en deux morceaux :

- **La page 3D** (`index.html`, `img/`, `vendor/`) : site statique, hébergé sur **Vercel**.
- **Le serveur du chat** (`server.js`) : hébergé sur **Render**, gratuit.

## En local

```
npm install
npm start
```
puis http://localhost:5173 (page et chat ensemble).

## 1. Serveur du chat sur Render

1. Mettre ce dossier sur GitHub (dépôt privé possible).
2. Sur https://dashboard.render.com : **New → Blueprint**, choisir le dépôt. Render lit `render.yaml` et crée le service `ville-novi`.
3. Attendre le premier déploiement, puis noter l'adresse, par ex. `https://ville-novi.onrender.com`.
4. Vérifier : cette adresse doit afficher la ville.
5. Si la ville est servie depuis une autre adresse que `lucas-troteseil.fr`, l'ajouter dans la variable `ALLOWED_ORIGINS` du service (adresses séparées par des virgules).

Offre gratuite : le serveur s'endort après 15 min sans visiteur et met 30 à 50 s à se réveiller.
Pendant ce temps la ville fonctionne en solo, le chat se connecte ensuite tout seul.

## 2. Page 3D sur Vercel

1. Dans `index.html`, remplir la ligne :
   ```
   <meta name="novi-ws" content="wss://ville-novi.onrender.com/ws">
   ```
   (avec l'adresse Render obtenue à l'étape 1, en `wss://` et terminée par `/ws`).
2. Déployer le dossier sur Vercel (seuls `index.html`, `img/` et `vendor/` sont utiles à la page).

## Voix

La voix fonctionne en https (c'est le cas sur Vercel). Elle relie les visiteurs en pair-à-pair via le serveur STUN de Google ;
sur certains réseaux d'entreprise très fermés, elle peut ne pas passer (il faudrait alors un serveur TURN). Le chat écrit marche partout.

## Relais TURN pour la voix (recommandé)

Sans relais, deux visiteurs sur des réseaux fermés (4G, réseau d'entreprise, certaines box) ne s'entendent pas :
la liste « en ligne » affiche alors ⚠️ à côté du visiteur. Le chat écrit marche toujours.

Option gratuite : **Cloudflare Realtime TURN** (1 To/mois offert).
1. Tableau de bord Cloudflare → Realtime → TURN Server → créer une clé.
2. Noter le **Turn Token ID** et l'**API Token** affichés.
3. Sur Render, service `ville-novi` → Environment → ajouter `CF_TURN_KEY_ID` et `CF_TURN_API_TOKEN`.

Autre serveur TURN : variables `TURN_URLS` (séparées par des virgules), `TURN_USERNAME`, `TURN_CREDENTIAL`.
