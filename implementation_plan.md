# Cahier des Charges & Architecture — Nakama (PWA)

> [!NOTE]
> **Périmètre actuel** : Conception fonctionnelle et architecture cible uniquement (aucune installation sur le poste professionnel). Le développement se fera sur une machine dédiée, reliée à GitHub pour déploiement automatisé sur **Synology DS918+ + Cloudflare**.

---

## 1. Vision & Parcours Utilisateurs

Une Web App mobile-first (PWA installable sur iPhone et Android) pensée pour toute la famille, où **chaque enfant gère sa propre bibliothèque**, tout en offrant aux parents un **cockpit d'achat en magasin et de gestion secrète des cadeaux**.

### Matrice des Rôles & Droits

| Fonctionnalité | Compte `PARENT` | Compte `CHILD` (Enfant) |
| :--- | :--- | :--- |
| **Sa propre bibliothèque** | — *(gère celles des enfants)* | **Autonome** : ajoute des séries, coche ses tomes `Possédé` / `Manquant`, gère ses prêts et son marque-page de lecture |
| **Bibliothèques de la fratrie** | **Contrôle total** sur tous les enfants + vue consolidée | **Lecture seule** sur les collections de ses frères/sœurs (pratique pour savoir à qui emprunter une série) |
| **Suivi de lecture** | Voit où en est chaque enfant | Marque son **"Dernier tome lu"** (indépendant du dernier tome possédé) |
| **Gestion des prêts** | Voit tous les prêts en cours et les retards | Bouton 1-tap **"Prêté à [Frère/Sœur]"** ou **"Prêté à un copain"** + date automatique et alerte visuelle si prêté depuis longtemps (ex: > 30 jours) |
| **Top 3 Personnages** | Consulte + mode **"Mémo visuel en boutique"** | Choisit et classe librement son **Top 1, 2, 3** de personnages par série |
| **Wishlist Figurines / Goodies** | Voit tout, ajoute des surprises cachées, gère prix, marchand, qui a acheté (`Papa`/`Maman`) et statut (`Repéré` / `Acheté` / `Offert`) | Ajoute/modifie ses propres envies, **sans jamais voir** les statuts d'achat, prix parents, ni les idées secrètes ajoutées par les parents |
| **Tomes achetés en avance (Cadeaux)** | Peut marquer un tome manquant comme **`Acheté en secret`** (évite les doublons entre parents en magasin !) | Continue de voir ce tome comme `Manquant` jusqu'au jour où le parent clique sur *"Offrir"* |

---

## 2. Zoom Fonctionnel : Les 5 Piliers Clés

### A. Gestion Fine des Éditions Multiples (Marché Français)
En manga VF, mélanger toutes les éditions casse le calcul du "Prochain tome" et les scans ISBN. L'application distingue **3 niveaux clairs** :

1. **Format d'édition suivi pour la série** (`Format principal`) :
   * Lors de l'ajout d'une série, choix de l'édition collectionnée : **Classique**, **Perfect / Prestige**, **Double / Omnibus** (ex: *Naruto Hokage*, *One Piece*, *L'Attaque des Titans Colossale*).
   * *Impact* : Adapte le nombre total de tomes attendus en VF (ex: *Fullmetal Alchemist* = 27 tomes en Classique vs 18 tomes en Perfect) et la numérotation de la grille.
   * *Cas hybride géré* : Possibilité d'enregistrer un tome **Double** (ex: couvrant les tomes `1-2`) qui valide automatiquement les cases `1` et `2` pour ne pas fausser le calcul du prochain tome (`T.3`) !
2. **Variante par tome (`Classique` vs `Collector / Limitée`)** :
   * Un tome précis (ex: *Spy x Family T.13*) peut être marqué en **Édition Collector** (badge doré ★ sur la grille, ISBN distinct reconnu au scan, note sur le coffret/goodie inclus).
   * S'il est possédé en `Collector`, le Tome 13 est bien considéré comme acquis (pas de doublon en Classique dans la liste d'achats).
   * Inversement, un enfant peut signaler qu'il vise spécifiquement la version `Collector` d'un tome à paraître.
3. **Onglet / Section "Hors-séries & Spin-offs" rattaché à la série** :
   * Regroupe les **Tomes 0** (ex: *Jujutsu Kaisen 0*), **Guidebooks / Fanbooks**, **Romans (Light Novels)**, **Artbooks** et **Coffrets vides/complets**, sans polluer le compteur de suite directe (`T.1` $\rightarrow$ `T.N`).

### B. Suivi de Collection, Lecture & Prêts
* **Saisie express par plage ("Jour 1")** : Bouton rapide sur chaque fiche série *"Je possède du Tome 1 au Tome X"* permettant d'enregistrer en 2 secondes les étagères déjà remplies, avant d'ajuster au cas par cas les éventuels tomes *Collector* ou prêtés.
* **Grille visuelle des tomes** par série avec code couleur immédiat :
  * 🟢 **Possédé** (+ étoile ★ si *Collector*)
  * ⚪ **Manquant**
  * 🟠 **Prêté** (affiche l'initiale ou le prénom de l'emprunteur + badge d'alerte ⏰ si prêté depuis plus de 30 jours)
  * 🟣 **Cadeau en stock** *(visible uniquement sur les comptes `PARENT`)*
* **Marque-page de lecture 📖** : Indique jusqu'à quel tome l'enfant a lu (ex: *Possède 14 tomes — Lu jusqu'au T.9*). Permet aussi à l'enfant de filtrer sa bibliothèque sur *"Séries avec des tomes à lire"*.
* **Vue globale "Mes Prêts"** : Un récapitulatif dédié listant tous les mangas actuellement sortis de la chambre (*"Tome 4 de One Piece prêté à Lucas depuis 42 jours"*) avec bouton *"Rendu !"*.

### C. Scan Caméra ISBN-13 Ultra-Rapide
Deux modes accessibles en 1 geste depuis le bouton central :
1. **Mode Magasin ("Est-ce qu'on l'a ?")** :
   * Scanne le code-barres au dos du manga.
   * Identifie la série, le numéro de tome **et le type d'édition** (Classique, Collector, Perfect...).
   * Affiche instantanément quel(s) enfant(s) suivent cette série :
     * *"Léo suit cette série (arrêté au T.11) $\rightarrow$ **Tome 12 MANQUANT : bon à prendre !**"*
     * *"Attention : déjà possédé par Léo (en édition Classique)"*
     * *(Parent uniquement)* *"STOP : Déjà acheté en secret par Maman pour Noël !"*
2. **Mode Maison ("Ajout en rafale")** :
   * La caméra reste ouverte : chaque bip ajoute directement le tome dans la bibliothèque sélectionnée avec retour vibrant/sonore (idéal pour scanner 30 mangas au démarrage ou au retour des courses).

### D. Top 3 Personnages & "Mémo Visuel Boutique"
* Sur chaque fiche série, l'enfant sélectionne visuellement son **Top 1, 2, 3** parmi les portraits officiels récupérés automatiquement (AniList).
* **Côté Parent — Mode "Mémo Visuel en Boutique"** :
  * En convention, magasin geek ou rayon figurines, le parent filtre sur un enfant et voit en un clin d'œil une **planche contact grand format des visages de tous ses personnages préférés** (avec leur nom et le manga associé), même s'il n'y a pas d'objet précis dans la wishlist.
  * Un tap sur un personnage permet d'ailleurs d'ajouter à la volée une photo prise en magasin comme **idée cadeau secrète** (`isParentSecret = true`) avec son prix et le nom de la boutique !

### E. Vue "Shopping / Cadeaux" (Cockpit Mobile Parent)
Filtrable par enfant (ou "Tous les enfants"), divisée en 3 sous-vues rapides :
1. **Tomes à acheter** :
   * Priorise d'abord les **trous dans la collection** (ex: manque T.4 alors qu'il a T.5), puis le **prochain tome logique** (`max + 1` $\le$ tomes parus en VF).
   * Filtre en 1 clic : *"Uniquement le prochain tome de chaque série"* vs *"Tous les tomes manquants parus"*.
   * Action rapide en caisse : *"Acheté (ranger dans sa biblio)"* ou *"Acheté en cachette (Cadeau)"*.
2. **Wishlist Figurines & Goodies** :
   * Regroupe les envies saisies par l'enfant **et** les trouvailles secrètes ajoutées par les parents (invisibles pour l'enfant).
   * Affiche portrait du personnage lié, lien marchand, budget estimé, quel parent s'en occupe et statut secret (`Repéré` $\rightarrow$ `Acheté` $\rightarrow$ `Offert`).
3. **Mémo Visages (Top Personnages)** : La galerie visuelle rapide en magasin.
4. **Lien de partage temporaire "Idées Cadeaux Famille" (WhatsApp)** :
   * Le parent génère un lien privé sans compte (avec date d'expiration, ex: après Noël ou un anniversaire) pour un enfant donné.
   * Les proches (grands-parents, parrain, marraine) voient une page épurée listant *les prochains tomes sûrs à offrir + la wishlist disponible + le Top personnages*.
   * Un bouton **« Je m'en occupe ! (Prénom : Mamie) »** réserve l'article instantanément : il disparaît de la liste des autres proches et s'affiche comme `Réservé par Mamie` chez les parents, tout en restant **100 % invisible pour l'enfant**.

---

## 3. Modèle de Données Enrichi (SQLite)

```mermaid
erDiagram
    USERS ||--o{ CHILD_SERIES : "possede"
    USERS ||--o{ WISHLIST_ITEMS : "souhaite"
    SERIES_CATALOG ||--o{ CHILD_SERIES : "decrit"
    SERIES_CATALOG ||--o{ CHARACTERS_CATALOG : "contient"
    CHILD_SERIES ||--o{ VOLUMES : "contient"
    CHILD_SERIES ||--o{ FAVORITE_CHARACTERS : "Top 1-3"
    CHARACTERS_CATALOG ||--o{ FAVORITE_CHARACTERS : "reference"
    CHARACTERS_CATALOG ||--o{ WISHLIST_ITEMS : "associe"

    USERS {
        int id PK
        string username UK
        string displayName
        string passwordHash
        string role "PARENT | CHILD"
        string avatarColor
    }

    SERIES_CATALOG {
        int id PK
        int anilistId UK
        string titleFr
        string titleOriginal
        string synopsis
        string coverUrl
        string statusFr "ONGOING | FINISHED"
        string publisherFr
    }

    CHILD_SERIES {
        int id PK
        int childId FK
        int seriesCatalogId FK
        string trackedEdition "CLASSIC | PERFECT | DOUBLE | COLOSSAL"
        int totalVolumesEditionFr "Nb tomes parus VF dans cette edition"
        int lastReadVolume "Marque-page dernier tome lu"
        string trackingStatus "ACTIVE | PAUSED | COMPLETED"
    }

    VOLUMES {
        int id PK
        int childSeriesId FK
        string category "MAIN | SPINOFF | GUIDEBOOK | NOVEL | BOXSET"
        int volumeNumber "Numero principal (0, 1, 2...)"
        int volumeNumberEnd "Optionnel si tome double/triple (ex: 1-2)"
        string editionVariant "CLASSIC | COLLECTOR | PERFECT | DOUBLE"
        boolean wantedAsCollector "Souhaite la version Collector"
        string customTitle "Titre si Hors-serie / Roman"
        string isbn13
        string coverUrl
        string notes "Ex: Jaquette alternative + cartes"
        string status "OWNED | MISSING | LOANED"
        int loanedToUserId "FK optionnelle si prete a frere/soeur"
        string loanedToName "Nom libre si prete a un copain"
        datetime loanedAt "Date du pret"
        string secretGiftStatus "NONE | SPOTTED | BOUGHT_SECRET (Parent only)"
        int secretBoughtByUserId "Parent ayant achete en secret"
    }

    CHARACTERS_CATALOG {
        int id PK
        int seriesCatalogId FK
        int anilistCharId
        string name
        string imageUrl
    }

    FAVORITE_CHARACTERS {
        int id PK
        int childSeriesId FK
        int characterCatalogId FK
        int rank "1 | 2 | 3"
    }

    WISHLIST_ITEMS {
        int id PK
        int childId FK
        int seriesCatalogId FK
        int characterCatalogId FK
        string title
        string imageUrl
        string childNotes
        boolean isParentSecret "100% invisible enfant si true"
        string giftStatus "IDEA | SPOTTED | BOUGHT | GIFTED (Parent only)"
        int handledByParentId "Parent qui gere l'achat"
        real estimatedPrice "Parent only"
        string merchantUrl
        string parentNotes "Ex: Vu chez Cultura rayon fond droite"
    }
```

---

## 4. Architecture & Déploiement Cible (Synology DS918+ & Cloudflare)

```mermaid
flowchart LR
    Dev["Machine Dédiée Dev"] -- "git push" --> GH["GitHub Repo Privé + GitHub Actions"]
    GH -- "Build auto image amd64" --> GHCR["GitHub Container Registry (ghcr.io)"]
    GHCR -- "Pull en 1 clic" --> NAS["Synology DS918+ (Container Manager)"]
    NAS -- "Volume persistant" --> DB[("/volume1/docker/nakama/data (SQLite + Photos)")]
    CF["Cloudflare (HTTPS + Protection)"] <--> NAS
    Mobiles["Smartphones Parents & Enfants (PWA + Caméra)"] -- "https://nakama.domaine..." --> CF
```

* **Stack conteneur unique** : Frontend **React 19 + Vite PWA + Tailwind** compilé et servi par **Node.js 22 + Hono + Drizzle ORM + SQLite (mode WAL)**.
* **APIs externes gratuites** :
  * **AniList GraphQL** (+ fallback **Jikan**) pour séries, couvertures et portraits HD des personnages.
  * **Google Books + Open Library + BNF (Catalogue général français)** pour convertir avec précision un ISBN-13 français en `(Série, N° de tome, Édition Classique/Collector/Perfect)`.
* **Zéro maintenance serveur** : Sauvegarde native du dossier `/volume1/docker/nakama/data` via **Synology Hyper Backup**.
