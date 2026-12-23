# Mon Trello

Gestionnaire Kanban personnel pour organiser des projets d'école, d'entreprise et personnels. Interface en français, React + shadcn/ui, API FastAPI et PostgreSQL.

## Fonctionnalités V1

- Tableaux classés par catégorie, modification et archivage réversible.
- Colonnes personnalisables et réordonnables.
- Cartes avec description, échéance, étiquettes et checklist réordonnable.
- Déplacements par glisser-déposer et commandes accessibles au clavier.
- Recherche, filtres et consultation/restauration des archives.
- Sauvegarde en base et détection des conflits entre onglets.

**Cette V1 n'a pas d'authentification.** Toute personne pouvant joindre l'application peut consulter et modifier les projets. Utiliser uniquement un accès réseau privé ou restreint jusqu'à l'ajout de l'authentification.

Dans le détail d'une carte, saisir la poignée d'une étape pour la déplacer dans la checklist. Les indices visibles commencent à `0` et suivent l'ordre des étapes ; texte et cases cochées restent associés à leur étape. Cliquer sur **Enregistrer la carte** pour sauvegarder cet ordre. Au clavier : placer le focus sur la poignée, appuyer sur Espace, utiliser les flèches puis Espace pour déposer, ou Échap pour annuler.

Les cartes utilisent aussi une poignée. Un aperçu suit le pointeur et indique leur destination, y compris pendant le défilement. Le dépôt sauvegarde une seule fois ; Échap ou un dépôt hors du tableau annule le geste. En cas d'erreur, le tableau revient à l'état enregistré, ou recharge la version serveur en cas de conflit entre onglets.

## Démarrage avec Docker Compose

Prérequis : Docker Engine avec le plugin Compose v2 et une base PostgreSQL créée séparément. Le Compose démarre uniquement `web`, `api` et `migrate` : il ne crée ni serveur, ni base, ni volume PostgreSQL. Le réseau Docker externe `dokploy-network` doit déjà exister, et le serveur PostgreSQL doit y être joignable par son nom interne.

```bash
cp .env.example .env
```

Renseigner uniquement `DATABASE_URL` dans ce fichier local, sans le committer. Utiliser l'URL de connexion interne fournie pour la base, avec un nom d'hôte joignable depuis les conteneurs ; `localhost` désignerait le conteneur lui-même. Les caractères réservés du mot de passe doivent être encodés en pourcentage dans l'URL (par exemple `@` devient `%40`). Aucun secret n'est fourni par défaut ; le Compose refuse de démarrer si cette variable est vide. `WEB_PORT` est facultative et conserve le port local 8080 par défaut.

```bash
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

Ouvrir <http://localhost:8080>. Le port est publié uniquement sur `127.0.0.1` ; l'API ne publie aucun port. L'exposition du serveur PostgreSQL dépend de sa configuration séparée. Une base vide présente un espace vide ; aucune donnée de démonstration n'est insérée automatiquement.

Le service `migrate` attend la disponibilité de PostgreSQL pendant au plus 60 secondes, puis applique les migrations et se termine avec le code 0. `api` démarre ensuite, puis `web` quand l'API est prête. Si la connexion reste impossible, `migrate` échoue et bloque ce démarrage. La limite d'attente ne borne pas la durée des migrations. La persistance et les sauvegardes relèvent du service PostgreSQL externe.

Pour arrêter les conteneurs en conservant les données :

```bash
docker compose down
```

Cette commande n'arrête pas le serveur PostgreSQL externe. Lors du passage depuis l'ancien Compose, les données de son volume ne sont ni transférées ni supprimées automatiquement. Préserver la base et les volumes précédents, puis planifier une reprise des données avant de changer de connexion si nécessaire ; ne pas ajouter automatiquement `--remove-orphans`, `--volumes` ou `-v`.

## Déploiement dans Dokploy

1. Créer ou sélectionner un service PostgreSQL séparé dans Dokploy et préparer la base applicative. Sa persistance et ses sauvegardes sont gérées indépendamment du Compose.
2. Rendre ce dépôt disponible à Dokploy, créer un service **Docker Compose** (pas Docker Stack), puis sélectionner `docker-compose.yml` et la source contenant le projet.
3. Dans les variables du service Compose, définir `DATABASE_URL` à partir de l'URL de connexion **interne** affichée dans l'interface PostgreSQL de Dokploy. Elle doit viser la base préparée, accessible sur le réseau partagé `dokploy-network`. Vérifier l'encodage en pourcentage des caractères réservés du mot de passe. Ne pas copier cette URL dans les journaux, captures ou échanges ; aucune autre variable de connexion n'est requise.
4. Construire et démarrer les services.
5. Dans **Domains**, choisir le service `web`, le port conteneur **8080**, le chemin `/`, puis configurer HTTPS sur le domaine voulu.
6. Vérifier `/api/health/ready`, créer un tableau fictif et vérifier qu'il persiste après redéploiement.

Ne pas rendre cette V1 publiquement accessible. Le routage HTTPS de Dokploy ne constitue pas un contrôle d'accès. Utiliser un réseau privé, un VPN ou une restriction d'accès existante adaptée à l'environnement.

Activer les **Isolated Deployments** si plusieurs applications utilisent des noms de services identiques. Les configurations Nginx et applicatives sont copiées dans les images : aucun fichier du dépôt n'est monté en production. Le domaine peut être géré dans Dokploy sans ajouter de labels Traefik manuellement. Voir la [documentation Compose de Dokploy](https://docs.dokploy.com/docs/core/docker-compose) et la [gestion des domaines](https://docs.dokploy.com/docs/core/docker-compose/domains).

`api` et `migrate` rejoignent le réseau externe partagé `dokploy-network` ainsi que le réseau interne `backend`. `web` reste sur `frontend` et `backend`. Si l'installation utilise un autre nom pour le réseau partagé, adapter uniquement `networks.dokploy.name` dans `docker-compose.yml` au réseau de la base. Voir les [réseaux Dokploy](https://docs.dokploy.com/docs/core/networks) et les [connexions aux bases](https://docs.dokploy.com/docs/core/databases/connection).

## Développement hors conteneurs

Prérequis : Python 3.12+ et Node.js 24 LTS avec npm. Les commandes suivantes utilisent SQLite uniquement pour le développement local ; le déploiement Compose utilise PostgreSQL.

Dans un premier terminal :

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
export DATABASE_URL=sqlite:///./dev.db
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Dans un second terminal :

```bash
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Vite relaie `/api` vers `127.0.0.1:8000`. Aucun secret ni URL de production n'est intégré au frontend. Pour utiliser PostgreSQL depuis l'hôte, fournir une `DATABASE_URL` visant une base séparée accessible depuis l'hôte. Cette adresse peut différer de l'URL interne utilisée par les conteneurs. Fournir les valeurs sensibles localement, sans les écrire dans une commande partagée ou l'historique du terminal. Le développement SQLite ci-dessus reste indépendant de Docker et de Dokploy.

## Vérifications

Depuis `backend/`, après installation des dépendances de développement :

```bash
.venv/bin/python -m pytest
.venv/bin/ruff check .
```

Depuis `frontend/` :

```bash
npm run lint
npm run test
npm run build
```

Pour les tests navigateur contre une instance locale isolée utilisant PostgreSQL, initialement vide :

```bash
npx playwright install chromium
E2E_BASE_URL=http://127.0.0.1:8080 npm run test:e2e
```

Ne pas pointer ces tests vers une instance contenant de vrais projets : ils créent et modifient des données synthétiques. Leurs données sont conservées dans l'instance de test pour faciliter le diagnostic. Le scénario d'écritures concurrentes vérifie les verrous PostgreSQL ; il ne s'applique pas au développement SQLite.

Les régressions de glisser-déposer peuvent aussi s'exécuter avec Vite seul (`npm run dev -- --host 127.0.0.1`) : ce fichier intercepte l'API avec des données synthétiques en mémoire et ne nécessite aucune base.

```bash
E2E_BASE_URL=http://127.0.0.1:5173 npm run test:e2e -- drag-interactions.spec.ts
```

## Structure

```text
backend/                  API, modèles SQLAlchemy, migrations Alembic et tests
frontend/                 Interface React, composants shadcn/ui et tests
docker-compose.yml        Services applicatifs reliés à PostgreSQL externe
docs/architecture.md      Périmètre et contrat API
docs/operations.md        Exploitation, sauvegarde et restauration
```

Les listes ordonnées sont réindexées transactionnellement. Une réorganisation coûte O(n) pour les éléments concernés ; ce choix privilégie une intégrité simple pour des tableaux personnels. La révision du tableau refuse une écriture périmée plutôt que d'écraser une modification provenant d'un autre onglet.

Les procédures de sauvegarde, de mise à jour et les limites sont décrites dans [docs/operations.md](docs/operations.md).

Les résultats effectivement exécutés pour cette V1 et leurs limites sont consignés dans [docs/validation.md](docs/validation.md).
