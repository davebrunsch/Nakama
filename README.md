# Nakama

Bibliothèque manga familiale (PWA) — React + Vite + Tailwind + Hono + SQLite.

## Déploiement Infomaniak (`web_nakama`)

1. Pousser ce dépôt sur `https://github.com/davebrunsch/Nakama` (branche `main`).
2. Dans la console SSH Infomaniak, relier `~/web_nakama` au dépôt GitHub :
   ```bash
   cd ~
   rm -rf web_nakama/* web_nakama/.* 2>/dev/null
   git clone https://github.com/davebrunsch/Nakama.git web_nakama
   ```
3. Dans le Manager Infomaniak (**Node.js Builder** de `web_nakama`) :
   - **Build** : `npm install && npm run build`
   - **Démarrage** : `npm run start:prod` (ou `node dist/main.js`)
4. Redémarrer l'application depuis le tableau de bord Infomaniak.
