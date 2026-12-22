# Nakama

Bibliothèque manga familiale (PWA) conçue pour gérer les collections partagées entre parents et enfants, deux maisons (*Chez Papa* / *Chez Maman*), les prêts, les achats en magasin et les cadeaux secrets.

Propulsée par un **backend 100 % PHP 8.2+ standard (zéro Node.js en production, zéro dépendance Composer)** compatible avec tout hébergement Web PHP / MariaDB classique (notamment **Infomaniak**).

## Fonctionnalités

### Bibliothèque & Suivi de lecture
* **Profils Parent / Enfant** : vue globale (*Tous*) pour les parents avec filtre par enfant en 1 clic, et espace dédié pour chaque enfant.
* **Éditions & Tomes spéciaux** : suivi par édition (*Classique*, *Perfect / Prestige*, *Double / Omnibus*, *Colossale*), gestion des plages de tomes doubles, hors-séries, guidebooks, romans et coffrets.
* **Deux maisons & Mode « Sac »** : localisation par série (*Chez Papa*, *Chez Maman*, *Partagé*) et déplacement par lot en un clic pour préparer le sac du week-end.
* **Avancement, Notes & Avis** : cycle 3 états par tome (*Manquant → Possédé → Lu*), double barre de progression, notation 1 à 5 étoiles, avis libre et Top 3 personnages favoris par série.

### Scanner ISBN-13 (Caméra & Saisie manuelle)
* **Mode Magasin** : vérification instantanée si le tome est manquant, déjà possédé, prêté, acheté en secret, ou déjà présent chez un frère/une sœur — avec ajout rapide (*Prendre*, *Cadeau secret*, *Envie*).
* **Mode Rafale** : enchaînement rapide des scans pour remplir une série complète.
* **Résolution multi-sources parallèle & Cache** : requêtes simultanées (`curl_multi`) vers Google Books, Open Library et la BnF, mises en cache dans MySQL (`isbn_cache`), et recherche de séries/personnages via l’API GraphQL AniList.

### Prêts, Cadeaux & Partage familial
* **Gestion des prêts** : prêts entre fratrie ou à des amis, compteur de jours et badge d’alerte automatique dès 30 jours de retard.
* **Cockpit Cadeaux (Parents)** : liste intelligente des prochains tomes à acheter (excluant les séries en pause/terminées), détection des doublons fratrie, statuts secrets (*Acheté en secret* masqué aux enfants), wishlist avec budget estimé et mémo visuel des personnages préférés.
* **Liens de partage familiaux** : création de liens temporaires (ex. pour grands-parents / WhatsApp) permettant aux proches de consulter les idées cadeaux et de réserver un tome ou un article sans compte.

### PWA, Administration & Sécurité
* **PWA installable & Hors-ligne** : Service Worker Workbox (`NetworkFirst` pour les données API, `CacheFirst` pour les couvertures) et routage par hash URL compatible avec le bouton Retour mobile.
* **Statistiques & Sauvegarde** : tableau de bord familial (tomes possédés, lus, prêts, répartition par maison, budget envies) et export complet en JSON.
* **Sécurité** : sessions signées HMAC stockées en base, hachage Argon2id / Bcrypt (avec migration transparente automatique des anciens hash Node `scrypt`), 2FA TOTP chiffrée AES-256-GCM, rate limiting persistant en base MySQL, journal d’audit et validation stricte des URLs.

---

## Stack technique

* **Backend (Production)** : **PHP 8.2 / 8.3 standard** (`PDO MySQL`, `ext-curl`, `ext-openssl`, `ext-intl`, `ext-mbstring`) — **aucune dépendance Composer ni Node.js sur le serveur**.
* **Base de données** : MySQL 8+ ou MariaDB 10.4+
* **Frontend (compilé en statique)** : React 19, TypeScript, Vite 6, Tailwind CSS 4, Lucide Icons, `html5-qrcode`, `qrcode`, `vite-plugin-pwa`

---

## Structure du projet

```text
├── api/
│   ├── index.php           # Contrôleur frontal REST PHP (/api/*)
│   ├── migrate.php         # Script CLI optionnel d'initialisation/migration SQL
│   ├── router.php          # Routeur local de développement (php -S)
│   └── src/                # Cœur PHP 8.2+ (protégé par .htaccess)
│       ├── Auth/           # Sessions HMAC, Argon2id/Bcrypt + migration scrypt, TOTP 2FA, RateLimit SQL, Audit
│       ├── Routes/         # 54 endpoints REST (Auth, Users, Catalog, Library, Loans, Scanner, Gifts, Share, Stats)
│       ├── Services/       # AniList GraphQL et résolution ISBN parallèle (curl_multi)
│       ├── Utils/          # Validation URL, normalisation Unicode et calculs de collection
│       ├── Database.php    # Connexion PDO (supporte DATABASE_URL ou DB_HOST/DB_NAME/...)
│       └── Schema.php      # Initialisation et migration automatique sans perte de données
├── public/
│   └── .htaccess           # Routage Apache Infomaniak (API + statiques + fallback SPA + protection .env)
├── src/client/             # Application PWA React 19 compilée dans dist/
└── tests/
    └── nakama_test.php     # Suite de tests unitaires et d'intégration PHP
```

---

## Développement local

### Prérequis
* PHP ≥ 8.2 (avec `pdo_mysql`, `curl`, `openssl`, `intl`, `mbstring`)
* Node.js ≥ 20 *(uniquement sur le poste de dev pour compiler le frontend Vite)*
* Base de données MySQL ou MariaDB

### Configuration (`.env`)
Copiez `.env.example` vers `.env` :
```env
DATABASE_URL="mysql://utilisateur:motdepasse@127.0.0.1:3306/nakama"
SESSION_SECRET="chaine-aleatoire-de-32-caracteres-minimum"
APP_ENV="development"
```
*(Vous pouvez aussi utiliser `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` et `DB_PASSWORD` à la place de `DATABASE_URL`).*

### Commandes utiles
```bash
npm install          # Installer l'outillage frontend (Vite / React / Tailwind)
npm run dev:server   # Lancer l'API PHP locale sur http://127.0.0.1:3000
npm run dev:client   # Lancer Vite avec rechargement à chaud (proxy /api -> :3000)
npm test             # Exécuter la suite de tests PHP
npm run typecheck    # Vérifier le typage TypeScript du client
npm run build        # Assembler le site complet prêt à déployer dans dist/
npm run package      # Générer dist/ + l'archive prête à téléverser nakama-php-deploy.zip
```

> **Initialisation automatique SQL** : aucune commande manuelle n’est requise sur Infomaniak. Au premier appel, `Schema::ensureOnce()` crée automatiquement les tables manquantes (installation vierge) ou applique les mises à jour de schéma (base existante) puis pose un verrou léger en cache.

---

## Déploiement manuel sur Infomaniak (Hébergement Web PHP Standard)

Plus besoin d’instance **Node.js** sur Infomaniak : un site **PHP standard** (PHP 8.2 ou 8.3, Apache) suffit.

### 1. Récupérer le paquet prêt à déployer
Deux choix :
* **En local** : lancez `npm run package` pour obtenir le dossier `dist/` et l’archive **`nakama-php-deploy.zip`**.
* **Sans Node en local (depuis GitHub)** : ouvrez l’onglet **Actions → Build PHP Deployment Package** sur GitHub et téléchargez l’artefact **`nakama-php-deploy`**.

### 2. Téléverser sur votre site PHP Infomaniak
1. Dans le **Manager Infomaniak**, créez ou basculez votre site sur **PHP 8.2 ou 8.3** (dossier cible par ex. `/sites/nakama...` ou `/web_nakama`).
2. Ouvrez le **Web FTP / Gestionnaire de fichiers Infomaniak** (ou FileZilla / SSH) à la racine de ce site :
   * Envoyez `nakama-php-deploy.zip` puis cliquez sur **Décompresser** *(ou transférez le contenu de `dist/` par FTP, en pensant à inclure le fichier caché `.htaccess`)*.
   * Supprimez l’archive `.zip` après décompression.

### 3. Configurer `.env`
À la racine du site (au même niveau que `index.html` et `.htaccess`, qui bloque tout accès web à `.env`) ou un dossier au-dessus :
* **Si vous migrez depuis l’ancienne version Node.js** : conservez simplement votre fichier **`.env` existant** (`DATABASE_URL` et `SESSION_SECRET`).
  * Vos séries, tomes, sessions connectées, clés 2FA TOTP et mots de passe existants fonctionnent immédiatement (les anciens mots de passe `scrypt` sont automatiquement convertis vers Argon2id/Bcrypt lors de la connexion).
* **Nouvelle installation** : renommez `.env.example` en `.env` et renseignez vos identifiants MariaDB Infomaniak + un `SESSION_SECRET` aléatoire d’au moins 32 caractères.
