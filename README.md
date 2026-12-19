# FOOTBALL INTELLIGENCE AI

Plateforme publique d'analyse statistique du football, modélisation mathématique de Poisson, interprétation tactique via Google Gemini API et audit automatisé des performances probabilistes (Brier Score).

## Architecture

- **Frontend** : React 19, TypeScript, Tailwind CSS v4, React Router, Recharts, Lucide Icons.
- **Backend API & Planificateur** : Express (`server.ts`) hébergeant les routes protégées `/api/admin/*`, la vérification d'identité Firebase (`firebase-admin/auth`), le connecteur centralisé API-Football (`server/apiFootball.ts`) et le générateur Gemini Interactions API (`server/geminiAnalyst.ts`).
- **Moteur Mathématique** : Module indépendant (`src/engine/poisson.ts`, `src/engine/verification.ts`) testé via `node:test`.
- **Base de données & Sécurité** : Firebase Authentication (Google) & Cloud Firestore (13 collections, règles strictes d'immuabilité des prédictions dans `firestore.rules` et index composites dans `firestore.indexes.json`).
- **Firebase Cloud Functions (Déploiement Production)** : Tâches planifiées Cloud Scheduler dans `functions/src/index.ts`.

## Configuration & Variables d'environnement

1. Renseignez les secrets serveur (jamais exposés au frontend) :
   - `GEMINI_API_KEY` : injecté côté serveur pour les rapports tactiques Gemini (`gemini-4-hydrogen`).
   - `API_FOOTBALL_KEY` : clé API-Football (`v3.football.api-sports.io` ou RapidAPI), configurable via les secrets serveur ou directement depuis l'onglet **Administration** après connexion Google.
2. Démarrez l'application :
   ```bash
   npm run dev
   ```
3. Exécutez les tests unitaires du moteur statistique :
   ```bash
   npx tsx --test src/engine/poisson.test.ts
   ```
4. Déployez les règles et index Firebase :
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```

## Transparence Méthodologique

Toutes les probabilités sont calculées mathématiquement par distribution bivariée de Poisson à partir des données réelles collectées. Gemini intervient uniquement pour rédiger l'interprétation tactique à partir des indicateurs déjà calculés, sans jamais modifier les probabilités ni inventer de statistiques. Les prédictions publiées sont immuables dans Firestore après publication.
