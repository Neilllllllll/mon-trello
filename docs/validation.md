# Validation de la V1 — 20 décembre 2026

> Les sections initiales ci-dessous décrivent la première configuration, avec PostgreSQL intégré au Compose. La configuration actuelle utilise une base externe ; ses contrôles sont consignés dans la section « Adaptation à PostgreSQL externe » en fin de document.

## Environnement et périmètre

Vérifications locales sur Linux avec Python 3.12.3, Node.js 24.18.0, Docker Engine 29.8.1 et Compose 5.1.2. Les conteneurs utilisent Python 3.12, Node 24 pour le build, Nginx 1.28 et PostgreSQL 17. Les dépendances applicatives sont verrouillées dans `backend/requirements*.txt` et `frontend/package-lock.json`.

Une instance Compose isolée avec une base neuve a été utilisée. Tous les tableaux, cartes et descriptions créés pendant les contrôles sont synthétiques. Aucun service Dokploy ni environnement existant n'a été modifié.

## Résultats exécutés

| Contrôle | Commande ou parcours | Résultat |
| --- | --- | --- |
| Tests backend | `.venv/bin/python -m pytest -q` | 43 réussis, SQLite |
| Lint Python | `.venv/bin/ruff check .` | Réussi |
| Format Python | `.venv/bin/ruff format --check .` | 14 fichiers conformes |
| Cohérence des dépendances Python | `.venv/bin/pip check` | Aucune dépendance incohérente |
| Tests frontend | `npm run test` | 10 réussis dans 4 fichiers |
| Lint frontend | `npm run lint` | Réussi, tests navigateur inclus |
| Typage et build | `npm run build`, également dans l'image Docker | Réussi |
| Configuration Compose | `docker compose config --quiet` avec configuration synthétique | Réussi |
| Images applicatives | `docker compose build` | API, migration et web construits |
| Démarrage complet | `docker compose up -d --wait` | Base et API disponibles, migration terminée avec code 0, web disponible |
| Chemin réseau complet | `GET /api/health/ready` via Nginx | 200, `status=ok` |
| Parcours navigateur | `npm run test:e2e` contre Nginx/FastAPI/PostgreSQL avec Chromium | 11 réussis |
| Persistance | `docker compose down`, puis `up -d --wait` sans supprimer le volume | Le tableau synthétique et ses trois cartes ont été conservés |
| Sauvegarde/restauration | `pg_dump --format=custom`, puis `pg_restore` dans une nouvelle base de contrôle | Tableau, trois cartes et révision Alembic `20261220_0001` présents |

Total : **64 tests automatisés réussis**, en plus des vérifications de déploiement local et d'exploitation.

## Parcours navigateur couverts

1. Créer un projet et une carte depuis l'interface, puis recharger la page.
2. Modifier description, échéance, étiquettes et checklist ; déplacer une carte par le formulaire.
3. Rechercher sans sensibilité aux accents, combiner les filtres et restaurer une carte archivée.
4. Archiver un projet, le retrouver et le restaurer.
5. Conserver un brouillon complet après une réponse 503 et réessayer.
6. Détecter un conflit de révision 409 réel, recharger le tableau et conserver la saisie.
7. Naviguer vers un autre tableau pendant une écriture et conserver la bonne association entre URL, tableau et mutations.
8. Réordonner des cartes au pointeur puis les déplacer vers une colonne vide.
9. Créer, renommer, déplacer au pointeur et par menu, puis supprimer une colonne vide.
10. Utiliser le tableau et la navigation sur un écran de 390 pixels sans débordement horizontal du corps de page.
11. Envoyer simultanément deux modifications avec la même révision à PostgreSQL : exactement une réponse 200 et une réponse 409, une seule incrémentation et aucun écrasement silencieux.

Les parcours vérifient également l'absence d'exception JavaScript. Le rendu de bureau a été inspecté visuellement sur des données synthétiques.

## Revue et corrections

Une revue indépendante de l'infrastructure a conduit à utiliser un healthcheck PostgreSQL TCP, pour éviter de lancer les migrations pendant le serveur temporaire d'initialisation. Une revue indépendante du code a identifié une course entre navigation et sauvegarde ; la correction associe les réponses au tableau sélectionné et ferme les éditeurs lors d'une navigation. Un test de régression a reproduit le défaut avant correction, puis les suites frontend et navigateur sont passées.

## Limites de cette validation

- Aucun déploiement réel dans Dokploy : domaine, certificat, routage Traefik et restriction d'accès restent à vérifier sur l'instance cible.
- Tests unitaires et API backend sur SQLite ; les parcours navigateur et le conflit concurrent utilisent PostgreSQL réel. Il ne s'agit pas d'une campagne de charge.
- Chromium uniquement ; Safari et Firefox n'ont pas été vérifiés.
- Images construites localement sur l'architecture de la machine ; pas de validation sur macOS/Apple Silicon.
- Sauvegarde restaurée et schéma vérifié dans une base de contrôle ; pas de bascule d'une instance active vers cette base.
- Aucune mesure de couverture de code ni audit exhaustif de sécurité ou de dépendances.
- L'authentification est reportée conformément au périmètre validé ; l'accès doit rester privé.

Les conteneurs de vérification sont arrêtés à la fin de la session ; leur volume de données synthétiques est conservé. Le démarrage normal décrit dans le README utilise son propre projet Compose et ne reprend pas ces données de test.

## Adaptation à PostgreSQL externe — 20 décembre 2026

Cette campagne concerne le Compose limité à `web`, `api` et `migrate`, avec `DATABASE_URL` comme seule configuration de connexion. PostgreSQL a été lancé séparément dans un réseau Docker temporaire distinct du réseau Dokploy réel. Aucun service existant ni aucune base de l'utilisateur n'a été consulté ou modifié.

| Contrôle exécuté | Résultat |
| --- | --- |
| Suite backend complète | 80 tests réussis, SQLite et horloges simulées pour les reprises et délais |
| Ruff | Lint réussi et 16 fichiers conformes au format |
| Configuration Compose | Trois services applicatifs, aucune déclaration de base ou volume PostgreSQL, URL obligatoire, API et migrations sur le réseau externe |
| Configuration sans URL | Refus explicite de démarrage |
| Images Docker | API, migration et web construits ; le build web inclut le typage TypeScript |
| Démarrage avec PostgreSQL séparé | Migration terminée avec code 0, API et web disponibles |
| Proxy et connexion à la base | `/api/health/ready` répond 200 via Nginx et l'alias privé de l'API |
| Tests navigateur | 11 parcours réussis contre PostgreSQL séparé, dont déplacements, archives, erreurs 409/503 et concurrence de révision |
| Mécanisme d'expiration forcée | Test court de `timeout --verbose` : code 124 et diagnostic sans URL |
| Indépendance de la base | Après `docker compose down`, PostgreSQL séparé reste en fonctionnement et disponible |
| Persistance après recréation de l'application | 12 tableaux synthétiques avec identifiants, révisions et nombres de cartes identiques |

Les tests de configuration couvrent notamment l'absence de repli sur les anciens paramètres, les URL incomplètes ou invalides, les ports, les identifiants encodés et la conservation des paramètres de connexion SSL. Les tests de disponibilité couvrent un `SELECT 1` réel sur SQLite, les erreurs transitoires, l'échéance, la fermeture des connexions et les erreurs CLI sans fuite de contenu.

Une revue indépendante de la configuration, des scripts de disponibilité et de la documentation n'a pas relevé de défaut fonctionnel important. Les résultats de la première campagne restent historiques : ils ne représentent pas un test de sauvegarde ou de restauration du futur service Dokploy.

Limites : le réseau externe a été simulé par un réseau local dédié ; aucune connexion au service PostgreSQL réel de Dokploy, aucun déploiement, transfert de données existantes, sauvegarde ou restauration sur cette cible n'a été effectué. La boucle de reprise est testée avec une horloge simulée ; le mécanisme OS de coupure a été exercé avec un délai court, sans attendre une panne réseau réelle pendant 60 secondes.

L'environnement temporaire de cette campagne est arrêté après vérification. Il n'est pas utilisé comme base applicative.
