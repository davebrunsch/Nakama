# Nakama

Bibliothèque manga familiale (PWA) conçue pour gérer les collections partagées entre parents et enfants, deux maisons (*Chez Papa* / *Chez Maman*), les prêts, les achats en magasin et les cadeaux secrets.

## Fonctionnalités

### Bibliothèque & Suivi de lecture
* **Profils Parent / Enfant** : vue globale (*Tous*) pour les parents avec filtre par enfant en 1 clic, et espace dédié pour chaque enfant.
* **Éditions & Tomes spéciaux** : suivi par édition (*Classique*, *Perfect / Prestige*, *Double / Omnibus*, *Colossale*), gestion des plages de tomes doubles, hors-séries, guidebooks, romans et coffrets.
* **Deux maisons & Mode « Sac »** : localisation par série (*Chez Papa*, *Chez Maman*, *Partagé*) et déplacement par lot en un clic pour préparer le sac du week-end.
* **Avancement, Notes & Avis** : double barre de progression (tomes possédés vs tomes lus), notation 1 à 5 étoiles, avis libre et Top 3 personnages favoris par série.

### Scanner ISBN-13 (Caméra & Saisie manuelle)
* **Mode Magasin** : vérification instantanée si le tome est manquant, déjà possédé, prêté, acheté en secret, ou déjà présent chez un frère/une sœur — avec ajout rapide (*Prendre*, *Cadeau secret*, *Envie*).
* **Mode Rafale** : enchaînement rapide des scans pour remplir une série complète.
* **Résolution multi-sources & Cache** : requêtes parallèles vers Google Books, Open Library et la BnF, mises en cache dans MySQL (`isbn_cache`), et recherche de séries/personnages via l’API GraphQL AniList.

### Prêts, Cadeaux & Partage familial
* **Gestion des prêts** : prêts entre fratrie ou à des amis, compteur de jours et badge d’alerte automatique dès 30 jours de retard.
* **Cockpit Cadeaux (Parents)** : liste intelligente des prochains tomes à acheter (excluant les séries en pause/terminées), détection des doublons fratrie, statuts secrets (*Acheté en secret* masqué aux enfants), wishlist avec budget estimé et mémo visuel des personnages préférés.
* **Liens de partage familiaux** : création de liens temporaires (ex. pour grands-parents / WhatsApp) permettant aux proches de consulter les idées cadeaux et de réserver un tome ou un article sans compte.

### PWA, Administration & Sécurité
* **PWA installable & Hors-ligne** : Service Worker Workbox (`NetworkFirst` pour les données API, `CacheFirst` pour les couvertures) et routage par hash URL compatible avec le bouton Retour mobile.
* **Statistiques & Sauvegarde** : tableau de bord familial (tomes possédés, lus, prêts, répartition par maison, budget envies) et export complet en JSON.
* **Sécurité** : sessions signées HMAC stockées en base, hachage `scrypt`, rate limiting anti-brute-force, validation stricte des URLs et révocation des sessions par utilisateur.

---

## Stack technique

* **Frontend** : React 19, TypeScript, Vite 6, Tailwind CSS 4, Lucide Icons, `html5-qrcode`, `vite-plugin-pwa`
* **Backend** : Node.js (≥ 20), Hono, Zod, Drizzle ORM, `mysql2` (MySQL / MariaDB)
* **Tests** : Vitest

---

## Structure du projet

```text
src/
├── client/
│   ├── components/     # Vues (Biblio, Détail série, Scanner, Prêts, Cadeaux, Admin, Partage)
│   ├── App.tsx         # Point d'entrée et routage public (/share/:token) / authentifié
│   └── types.ts        # Types partagés côté client
└── server/
    ├── auth/           # Sessions HMAC, scrypt, rate limiting
    ├── db/             # Schéma Drizzle (schema.ts) et migrations sûres (ensureSchema.ts)
    ├── routes/         # API REST Hono (auth, users, catalog, library, loans, scanner, gifts, share, stats)
    ├── services/       # Intégrations AniList et ISBN (Google Books, Open Library, BnF)
    ├── utils/          # Validation URL et calcul de couverture de tomes
    └── __tests__/      # Tests unitaires Vitest
```

---

## Développement local

### Prérequis
* Node.js ≥ 20
* Base de données MySQL ou MariaDB

### Variables d’environnement (`.env`)
```env
DATABASE_URL="mysql://utilisateur:motdepasse@localhost:3306/nakama"
SESSION_SECRET="chaine-aleatoire-de-32-caracteres-minimum"
PORT=3000
```

### Commandes utiles
```bash
npm install          # Installer les dépendances
npm run dev:server   # Lancer le serveur API Hono (tsx watch)
npm run dev:client   # Lancer le client Vite (proxy /api -> :3000)
npm test             # Exécuter les tests unitaires (Vitest)
npm run typecheck    # Vérifier le typage TypeScript (client + serveur)
npm run build        # Construire le client PWA et compiler le serveur dans dist/
npm run start:prod   # Démarrer le serveur en production (node dist/main.js)
```

> **Note base de données** : pour une installation vierge, `npm run db:push` initialise les tables. Sur une base existante (notamment MariaDB), le serveur applique automatiquement au démarrage les ajouts de colonnes, index et tables via `ensureSchema` et `ensurePhase5Schema` sans risque de perte de données.

---

## Déploiement Infomaniak (`web_nakama`)

1. Pousser le dépôt sur `https://github.com/davebrunsch/Nakama` (branche `main`).
2. Dans la console SSH Infomaniak, relier `~/web_nakama` au dépôt GitHub :
   ```bash
   cd ~
   rm -rf web_nakama/* web_nakama/.* 2>/dev/null
   git clone https://github.com/davebrunsch/Nakama.git web_nakama
   ```
3. Configurer `DATABASE_URL` et `SESSION_SECRET` dans les variables d’environnement (ou `.env`).
4. Dans le Manager Infomaniak (**Node.js Builder** de `web_nakama`) :
   * **Build** : `npm install && npm run build`
   * **Démarrage** : `npm run start:prod`
5. Redémarrer l’application depuis le tableau de bord Infomaniak.
