# Statys — Analyse de portefeuille pour institutions de microfinance

Plateforme multi-tenant pour les institutions de microfinance (IMF) de la zone
UEMOA. Un analyste importe la liste de ses prêts (CSV, Excel), suit le
portefeuille à risque (PAR 30, 90 et 180) par agence, agent de crédit ou produit,
explore chaque variable (analyses univariées et bivariées avec sélection
automatique des tests statistiques) et exporte un rapport PDF, qu'une synthèse
d'une page peut ouvrir.

📄 **[Rapport pédagogique d'exemple](docs/rapport-pedagogique-statys.pdf)** —
généré par la plateforme sur le jeu de démonstration (portefeuille de
microcrédits fictif en FCFA) : chaque analyse y est accompagnée d'un lexique qui
explique chaque indicateur en langage courant, pour un lecteur non
statisticien. C'est à la fois une vitrine du rendu et un guide de lecture des
rapports Statys.

**Principe de confidentialité** : le fichier importé reste en mémoire dans le
navigateur le temps de la session. Chaque calcul envoie à l'API Python la
tranche de données strictement nécessaire ; rien n'est écrit sur disque ni
stocké côté serveur.

## Architecture

Un seul projet Vercel, un seul repo :

- **Frontend** : Next.js 15 (App Router, React 19, TypeScript, Tailwind CSS) — dossier `src/`.
- **Moteur statistique** : fonctions serverless Python (FastAPI) — dossier `api/`.
  En dev, uvicorn sert l'API sur le port 8000 et Next.js proxifie `/api/py/*`
  vers elle (voir `next.config.mjs`) ; en production Vercel exécute
  `api/index.py` comme fonction serverless.
- **Aucune base de données** : les comptes, organisations et rôles sont gérés
  par Clerk ; les données analysées ne sont jamais stockées.

## Multi-tenant (Clerk)

Une **organisation Clerk = une institution**. La plateforme fonctionne dans deux
modes, détectés automatiquement :

- **Clerk configuré** (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` +
  `CLERK_SECRET_KEY`) : connexion via `/sign-in`, sélecteur d'organisation
  dans le header (gestion des membres et **invitations** intégrée), rôles.
- **Mode démo** (clés absentes) : compte unique `DEMO_EMAIL`/`DEMO_PASSWORD`
  de la Phase 1, badge « Mode démo » affiché — pratique en local et en CI.

Mise en place côté dashboard Clerk :

1. créer l'application, activer **Organizations** ;
2. (optionnel) créer le rôle personnalisé **`org:lecteur`** — clé exacte —
   pour le profil « lecteur seul » ;
3. renseigner les variables d'environnement (voir `.env.example`).

Correspondance des rôles :

| Rôle Clerk    | Rôle Statys          | Capacités |
|---------------|----------------------|-----------|
| `org:admin`   | Administrateur       | tout + gestion des membres/invitations (via le sélecteur d'organisation) |
| `org:member`  | Analyste             | import, analyses, export PDF |
| `org:lecteur` | Lecteur seul         | import et analyses, **pas d'export PDF** |

Un utilisateur sans organisation active est traité comme analyste. Pour que le
rôle « lecteur seul » ne puisse pas être contourné en quittant l'organisation,
rendez l'appartenance à une organisation obligatoire dans les réglages Clerk.

## Sécurité

- **Accès** : `src/middleware.ts` vérifie la session avant chaque page de `/app`
  et chaque appel au moteur (`/api/py` → 401), et refuse l'export PDF au rôle
  « lecteur seul » (403).
- **Données confinées** : la politique de contenu (`src/lib/content-security.ts`)
  fait refuser par le navigateur tout envoi vers un autre site que Statys, et
  Clerk s'il est configuré. Un service tiers (mesure d'audience, barre d'outils
  des aperçus Vercel…) doit y être ajouté explicitement pour fonctionner.
- **Lecture des fichiers Excel** : SheetJS ne publie plus ses correctifs sur npm.
  `xlsx` s'installe donc depuis `vendor/`, et `npm audit` ne le surveille pas.
  Pour le mettre à jour, déposez-y la dernière version de
  [cdn.sheetjs.com](https://cdn.sheetjs.com), puis
  `npm install xlsx@file:vendor/xlsx-<version>.tgz`.
- **Journal d'audit** : les connexions sont tracées nativement par Clerk
  (dashboard → Users/Sessions) ; chaque export PDF écrit une ligne JSON
  `pdf_export` dans les logs Vercel de la fonction Python. `user_id` et
  `organization_id` y sont vérifiés par le serveur ; `exported_by` et
  `organization` sont les libellés affichés dans le PDF ; s'y ajoutent la date,
  le nom du fichier et la volumétrie, jamais les données.

## Lancement en local

Prérequis : Node.js ≥ 22.12 et Python 3.12 (la version utilisée en production,
voir `.python-version` ; `scipy` 1.13 ne fournit pas de paquet pour Python ≥ 3.13).

```bash
# 1. Dépendances frontend
npm install

# 2. Dépendances Python (idéalement dans un venv)
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 3. Variables d'environnement
cp .env.example .env.local
# → renseignez AUTH_SECRET (openssl rand -hex 32), DEMO_EMAIL, DEMO_PASSWORD

# 4. Démarrage (Next.js + API Python ensemble)
npm run dev
```

L'application est disponible sur http://localhost:3000 (connexion avec
`DEMO_EMAIL` / `DEMO_PASSWORD`), l'API Python sur
http://localhost:8000/api/py/docs.

L'export PDF ne demande aucune installation sur la plupart des Linux x86-64.
Ailleurs (macOS, Windows, Linux sans `libxml2.so.2`), installez Pango comme
l'indique la [documentation de WeasyPrint](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html#installation).

## Tests

```bash
npm test             # import, préparation des analyses, rapport, accès
npm run lint         # ESLint
npm run typecheck    # TypeScript

# moteur statistique, API et rapport PDF
pip install -r requirements-dev.txt
cd api && python -m pytest -q
```

GitHub Actions les rejoue à chaque push, ainsi que le build de production
(`.github/workflows/verifications.yml`).

## Déploiement Vercel

Créer un projet Vercel pointant sur ce repo (racine du projet = racine du
repo). Vercel détecte Next.js et construit automatiquement `api/index.py` en fonction
serverless Python (`requirements.txt` à la racine). Définir les
variables d'environnement `AUTH_SECRET`, `DEMO_EMAIL`, `DEMO_PASSWORD` dans le
dashboard Vercel.

Points de vigilance :

- timeout des fonctions Python : `vercel.json` fixe `maxDuration: 60` pour la
  génération PDF ;
- bundle Python limité à 500 Mo non compressés : ne pas ajouter scikit-learn
  ou Playwright ;
- WeasyPrint s'appuie sur les bibliothèques natives Pango/HarfBuzz/Fontconfig,
  absentes du runtime Python serverless de Vercel. Une copie minimale (~15 Mo,
  build Amazon Linux 2023 / Python 3.12 assortie d'une police DejaVu) est
  vendue dans `api/_vendor/weasyprint/` et chargée par `_report.py`, qui se
  rabat sur celles du système si elle est inutilisable — voir
  `_VENDOR_LIB_ENTRYPOINTS` pour le détail du mécanisme (préchargement par
  chemin absolu + RUNPATH `$ORIGIN`, LD_LIBRARY_PATH étant inefficace une fois
  le processus démarré). Si l'export échoue quand même, l'API répond une 503
  explicite plutôt qu'un crash ASGI brut.

## Spécificités des fichiers français

L'import gère automatiquement (avec correction manuelle possible) :

- délimiteur CSV `;` (détection parmi `;`, `,`, tabulation, `|`) ;
- encodage UTF-8, UTF-16 ou Latin-1 (Windows-1252) ;
- lignes de titre au-dessus de l'en-tête, ignorées et signalées ;
- montants `1 234,56`, `1.234,56` ou `1,234.56`, avec ou sans unité (`FCFA`,
  `€`, `%`). La virgule ou le point décimal est reconnu **colonne par colonne** ;
  si rien ne permet de trancher (`950.000` : 950 000 ou 950 ?), la page Données
  montre la lecture retenue et permet de l'inverser ;
- dates `jj/mm/aaaa`, ISO et dates Excel, lues sans décalage de fuseau horaire ;
- codes à zéros initiaux (`00123`) et numéros de compte longs, gardés comme
  des identifiants et non comme des quantités ;
- détection du type de chaque colonne (numérique / catégorielle / date / texte)
  avec conversion manuelle — ex. un code 0/1 détecté « numérique » peut être
  forcé en « catégorielle ».

## Gros fichiers

Vercel limite chaque requête à 4,5 Mo. En conséquence :

- l'import retient au plus 500 000 lignes et le signale au-delà ;
- les statistiques d'une variable quantitative portent toujours sur toutes les
  lignes ;
- un croisement trop lourd porte sur un échantillon tiré sur tout le fichier,
  toujours le même pour un même fichier ; l'écran et le rapport l'indiquent ;
- un rapport trop lourd est allégé, sinon refusé avec la marche à suivre ;
  40 sections au plus.

## Portefeuille à risque

L'onglet Portefeuille demande deux colonnes, l'encours et les jours de retard, et
une troisième facultative, le montant accordé. Leur nom suffit souvent à les
reconnaître. Le calcul se fait dans le navigateur (`src/lib/portfolio.ts`) :

- **PAR** : encours des prêts en retard ÷ encours brut. Tout le capital restant dû
  du prêt compte, pas seulement ses échéances impayées.
- **Normes** : moins de 5 % à 30 jours ou plus, de 3 % à 90 jours ou plus, de 2 %
  au-delà de 180 jours — annexe de
  l'[instruction de la BCEAO n° 020-12-2010](https://www.bceao.int/sites/default/files/2017-11/-recueil-des-textes-legaux-et-reglementaires-regissant-les-sfd-de-lumoa.pdf),
  p. 161 du recueil. Elles visent l'institution entière : pour une agence ou un
  agent, elles servent de repère. Si elles changent, une seule constante est à
  modifier : `PAR_LEVELS`.
- **Lignes particulières** : un prêt soldé est ignoré ; un prêt au retard inconnu
  compte dans l'encours mais pas dans le PAR ; une ligne de total est écartée ;
  l'écran signale les encours négatifs et les retards de plus de dix ans.
- **Petits groupes** : sous 30 prêts actifs, un groupe reste affiché mais n'entre
  pas dans l'interprétation.

Le PAR décrit le jour de l'extraction. Le suivre de mois en mois demande une
extraction par mois.

## Rapport type

« Préparer le rapport type », dans les onglets Portefeuille et Rapport, assemble
en un clic (`src/lib/portfolio-report.ts`) :

1. une **synthèse d'une page** pour la direction ou les bailleurs : encours et PAR
   face aux normes, encours à régulariser pour revenir sous la norme, poids des dix
   plus gros prêts à risque, retards de moins de 30 jours, part des femmes, groupe
   le plus risqué de chaque répartition ;
2. la qualité du portefeuille ;
3. le PAR par agence, agent de crédit, produit, type de prêt, sexe et cycle, pour
   les colonnes que leur nom permet de reconnaître (`STANDARD_DIMENSIONS`).

Les analyses déjà faites dans les autres onglets suivent. La synthèse remplace le
résumé exécutif et ouvre toujours le rapport ; les autres sections se décochent et
se déplacent. Une réserve sur les données, comme un retard non renseigné, y figure
avant les conclusions. Elle ne cite aucun prêt en particulier.

## Rapport adapté à la microfinance ouest-africaine (UEMOA)

Le formulaire d'export (onglet Rapport) propose des options adaptées aux
institutions de la zone UEMOA (Niger, Sénégal, Côte d'Ivoire…) :

- **Devise** : FCFA (franc CFA — XOF) par défaut, avec euro, dollar US ou
  « Aucune » ; la devise figure sur la page de garde et dans l'annexe. Le
  formatage des montants suit la convention ouest-africaine (espace insécable
  comme séparateur de milliers, virgule décimale, FCFA sans décimales) via
  `format_currency()` dans `api/_report.py`.
- **Date d'arrêté** : jour de l'extraction des prêts, rappelé sur la page de
  garde, dans la synthèse et en annexe.
- **Lieu** : réutilisé dans le bloc de signature « Fait à …, le … » et sur la
  page de garde.
- **Logo de l'institution** : PNG/JPEG (500 Ko max), affiché en page de
  garde dans une pastille blanche (lisible quel que soit le logo) ; transmis
  en data URI et validé côté serveur comme les images de graphiques.
- **Confidentialité** : mention du secret professionnel prévu par la
  réglementation de la microfinance, et bloc de signature/visa en fin de rapport.
- **Jeu de démonstration** : l'onglet Données propose « Essayer avec le jeu
  d'exemple » — portefeuille fictif d'une institution nigérienne au
  30 novembre 2026 (`public/demo/portefeuille-microcredit-demo.csv`, 640 prêts
  générés, individuels ou en groupe solidaire : agences, agents de crédit,
  produits, cycles, encours en FCFA et jours de retard). Il passe par le pipeline d'import standard, comme un vrai fichier.

## Plan de construction

1. ✅ **Phase 1** — Socle Next.js + FastAPI, auth basique, onglet Données
   (import, aperçu paginé, conversion de types, qualité des données).
2. ✅ **Phase 2** — Analyse univariée : histogramme (classes ajustables),
   boxplot, QQ-plot, nuage valeur/index (jitter), test de normalité à
   sélection automatique (Shapiro-Wilk si n < 5000, sinon D'Agostino-Pearson),
   tableau complet (tendance centrale / dispersion / position), et pour les
   qualitatives : camembert (< 4 modalités) ou barres triées (≥ 4), tableau de
   fréquences avec cumulées et manquantes en catégorie à part.
3. ✅ **Phase 3** — Analyse bivariée. Quantitatif × quantitatif : nuage +
   régression (R²), Pearson / Spearman / Kendall avec p-value et IC 95 %,
   matrice de corrélation (heatmap). Qualitatif × quantitatif : arbre de
   décision implémenté en logique — normalité par groupe (Shapiro-Wilk),
   Levene (+ Bartlett en complément si normalité), puis Student / Welch /
   Mann-Whitney / ANOVA / ANOVA de Welch / Kruskal-Wallis, taille d'effet
   systématique (d de Cohen, η², ε², corrélation bisériale de rang), KS à
   deux échantillons en option. Si plus de deux groupes diffèrent, comparaisons
   deux à deux : Tukey-Kramer, Games-Howell ou Dunn-Holm. Qualitatif ×
   qualitatif : contingence (observés / attendus / résidus standardisés
   ajustés), Khi-deux, V de Cramér, barres empilées/groupées ; si un effectif
   attendu est inférieur à 5, Fisher exact (2×2) ou p-value simulée sur
   9 999 tableaux (au-delà).
4. ✅ **Phase 4** — Rapport PDF premium (WeasyPrint, rendu HTML/CSS → PDF) :
   page de garde brandée (institution, titre, auteur, couleur d'accent),
   sommaire avec numéros de page, résumé exécutif, une section par analyse
   effectuée (graphiques identiques à l'écran — capturés en PNG par Plotly
   côté navigateur, donc aucun moteur de rendu graphique dans la fonction
   serverless —, tableaux, interprétation automatique), méthodologie adaptée
   aux tests réellement utilisés, annexes de reproductibilité. Génération
   asynchrone avec progression, qui continue quand on change d'onglet ; les
   analyses sont journalisées automatiquement, puis se choisissent et
   s'ordonnent dans l'onglet Rapport.
5. ✅ **Phase 5** — Couche SaaS multi-tenant via Clerk : organisations =
   institutions, rôles admin/analyste/lecteur, invitations via le sélecteur
   d'organisation, localisation française, thème aligné ; repli « mode
   démo » automatique sans clés ; le middleware protège aussi l'API
   statistique (/api/py → 401 sans session) ; audit des exports enrichi
   (utilisateur + organisation).
6. ✅ **Phase 6** — Polish UI/UX : icône de marque, pages d'erreur et 404
   françaises, lien d'évitement clavier, focus visible homogène, respect de
   `prefers-reduced-motion`, contrastes relevés (WCAG AA), squelettes de
   chargement annoncés aux lecteurs d'écran, indicateurs de navigation
   (données chargées, compteur de sections du rapport), bandeau « étape
   suivante » après import, spinner de lecture, chargement paresseux de la
   librairie Excel (bundle initial allégé).
7. ✅ **Phase 7** — Dates : nombre de lignes, moyenne, médiane ou somme par
   jour, semaine, mois, trimestre ou année, avec recherche d'une tendance
   (Mann-Kendall, pente de Sen) ; répartition d'une variable qualitative par
   période ; délai en jours entre deux dates.
8. ✅ **Phase 8** — Microfinance : onglet Portefeuille (PAR 30, 90 et 180
   comparés aux normes de la BCEAO, encours par ancienneté du retard, prêt moyen,
   répartition par agence, agent de crédit, produit, sexe ou cycle), textes et
   jeu de démonstration adaptés aux IMF.
9. ✅ **Phase 9** — Rapport type : synthèse d'une page pour la direction ou les
   bailleurs, puis détail du risque, préparés en un clic ; date d'arrêté des
   données.
