# Exploitation de Mon Trello V1

## Services et configuration

| Service | Responsabilité | Disponibilité |
| --- | --- | --- |
| PostgreSQL externe | Service Dokploy séparé, base et persistance gérées hors du Compose | Connexion requise avant les migrations |
| `migrate` | Attente de PostgreSQL, puis `alembic upgrade head`, une seule exécution | Sortie attendue : 0 |
| `api` | API FastAPI sur le réseau interne | `/api/health/ready` |
| `web` | SPA et reverse proxy `/api` sur 8080 | `/healthz` |

Le Compose gère uniquement `migrate`, `api` et `web`. Il ne crée ni serveur, ni base, ni volume PostgreSQL. Le service web publie par défaut `127.0.0.1:8080`. Dokploy peut joindre son port conteneur 8080 via son routage. L'API ne publie aucun port. Les conteneurs applicatifs ne s'exécutent pas en tant que root.

`web` rejoint `frontend` et le réseau interne `backend`. `api` et `migrate` rejoignent `backend` et le réseau externe `dokploy-network`, partagé avec le service PostgreSQL. Le proxy utilise l'alias privé `mon-trello-api` sur `backend` pour joindre l'API sans dépendre des noms présents sur le réseau partagé. Le réseau externe doit déjà exister, y compris pour un lancement local avec Compose. Si la plateforme utilise un autre nom, adapter `networks.dokploy.name` dans le Compose au réseau de la base. Consulter les [réseaux Dokploy](https://docs.dokploy.com/docs/core/networks) et les [connexions aux bases](https://docs.dokploy.com/docs/core/databases/connection).

| Variable Compose | Défaut | Usage |
| --- | --- | --- |
| `DATABASE_URL` | aucun, obligatoire | Connexion à une base existante, pour `api` et `migrate` |
| `WEB_PORT` | `8080` | Port local du service web |

Dans l'interface du service PostgreSQL de Dokploy, récupérer l'URL de connexion **interne** et la renseigner comme `DATABASE_URL` dans les variables du service Compose. Son hôte doit être joignable sur le réseau partagé ; `localhost` dans un conteneur ne désigne pas le service PostgreSQL séparé. Les caractères réservés du mot de passe doivent être encodés en pourcentage dans cette URL (par exemple `@` devient `%40`). Le backend normalise les schémas `postgres://` et `postgresql://` vers `postgresql+psycopg`.

`DATABASE_URL` est la seule configuration de connexion : elle ne crée pas la base et ne modifie pas les identifiants PostgreSQL. Une rotation se fait côté service PostgreSQL, puis dans la variable du Compose, sans afficher ni journaliser sa valeur. `WEB_PORT` est facultative et n'est pas nécessaire au routage du domaine par Dokploy. Pour le développement hors conteneurs, une URL SQLite explicite reste possible, comme indiqué dans le README.

`docker compose config --quiet` vérifie la configuration sans afficher les valeurs interpolées. L'application n'affiche pas l'URL dans ses erreurs de connexion. Ne pas partager l'URL réelle, la sortie complète de `config`, de `inspect` ou l'environnement des conteneurs, qui peuvent contenir des secrets.

## Vérification après démarrage

```bash
docker compose ps
curl --fail http://127.0.0.1:8080/api/health/live
curl --fail http://127.0.0.1:8080/api/health/ready
docker compose logs --tail=100 migrate api web
```

`live` indique que le processus répond ; `ready` vérifie la connexion à la base. `migrate` exécute `timeout --verbose 60s python -m app.wait_for_database && exec alembic upgrade head` : dans Compose, l'attente de disponibilité est limitée à 60 secondes, avec un délai de connexion de 5 secondes par tentative. Ce délai ne limite pas la durée des migrations. Une base inaccessible entraîne un code de sortie non nul et bloque l'API ; une erreur de migration bloque également son démarrage. L'expiration de `timeout` produit le code 124 et un message générique d'arrêt du processus, sans afficher l'URL. `web` attend ensuite la readiness de l'API. Inspecter les journaux de `migrate` sans contourner ces dépendances, puis vérifier le réseau partagé, le nom interne, la base et les identifiants dans l'interface de la plateforme sans exposer l'URL.

Les journaux web contiennent méthode, chemin, statut et durée ; ils n'enregistrent pas le corps des cartes ni les paramètres de recherche. Les journaux sont des éléments d'exploitation à protéger. Prévoir leur rotation au niveau du moteur Docker ou de la plateforme.

## Sauvegarde PostgreSQL dans Dokploy

Un stockage persistant protège des redémarrages, pas d'une suppression ou d'une panne du disque. Configurer les sauvegardes sur le **service PostgreSQL séparé** dans Dokploy, avec une destination hors de l'hôte et une politique de conservation adaptée. Consulter la [procédure de sauvegarde Dokploy](https://docs.dokploy.com/docs/core/databases/backups).

Vérifier le statut de chaque sauvegarde, sa date et la présence de l'archive dans la destination prévue. Les archives doivent bénéficier des mêmes contrôles d'accès que la base. Une sauvegarde n'est considérée comme exploitable qu'après un test de restauration isolé. Le Compose applicatif ne contient pas de service `db` sur lequel exécuter des commandes de sauvegarde.

## Vérifier une restauration sans écraser la base active

1. Préparer un service PostgreSQL de vérification distinct, sans données à conserver, avec une version compatible avec l'archive.
2. Suivre la [procédure de restauration Dokploy](https://docs.dokploy.com/docs/core/databases/restore) en vérifiant explicitement la cible avant toute opération. Ne jamais sélectionner la base active pour un test.
3. Vérifier la réussite de la restauration et la présence du schéma, puis utiliser une instance applicative isolée avec la `DATABASE_URL` interne de cette cible.
4. Contrôler readiness, tableaux, colonnes et cartes synthétiques sur l'instance de vérification, sans exposer l'URL de connexion.

Une restauration réelle demande une fenêtre de maintenance, l'arrêt de `web` et `api`, une restauration dans une nouvelle base, puis une modification contrôlée de `DATABASE_URL` et un redémarrage. Conserver la base précédente jusqu'à validation. Le succès du démarrage seul ne valide pas l'intégralité des données restaurées.

## Passage depuis l'ancien Compose avec PostgreSQL intégré

Le retrait du service `db` et du volume du fichier Compose ne transfère pas les données vers PostgreSQL Dokploy et ne supprime pas automatiquement les anciens volumes. Avant de modifier la connexion, sauvegarder la base précédente, préparer la reprise dans le service PostgreSQL séparé et vérifier la restauration. Prévoir une maintenance pour empêcher les écritures concurrentes pendant la bascule. Conserver l'ancienne base et ses volumes jusqu'à validation explicite de la reprise.

Ne pas ajouter automatiquement `--remove-orphans`, `--volumes` ou `-v` aux commandes Compose lors de cette transition. Le traitement des anciens conteneurs et volumes doit faire l'objet d'une opération distincte, après identification de ce qu'ils contiennent et validation de la conservation des données.

## Mise à jour

1. Sauvegarder la base via son service PostgreSQL Dokploy et vérifier la disponibilité d'une archive restaurable.
2. Construire les nouvelles images avant la fenêtre de maintenance : `docker compose build`.
3. Ouvrir la fenêtre de maintenance et arrêter les accès et l'API avant toute modification du schéma : `docker compose stop web api`.
4. Appliquer les migrations : `docker compose run --rm migrate`. En cas d'échec, rester en maintenance et diagnostiquer avant de redémarrer.
5. Redémarrer : `docker compose up -d`.
6. Vérifier readiness, création/modification/déplacement d'une carte synthétique et persistance après redémarrage.

Les migrations doivent rester compatibles avec la version déployée ou être accompagnées d'une procédure de retour arrière explicite. Revenir à une ancienne image ne restaure pas automatiquement l'ancien schéma. Pour cette V1 initiale, ne pas utiliser `alembic downgrade base` sur une base à conserver : cela supprime les tables.

## Limites de cette version

- Aucune authentification ni autorisation : accès privé impératif.
- Une seule instance personnelle ; pas de partage entre comptes ou de temps réel. Rafraîchir le tableau pour voir les changements d'un autre onglet ; une révision périmée est signalée.
- Les glisser-déposer sont désactivés lorsque des filtres tronquent les colonnes pour éviter un mauvais calcul de position.
- Une seule machine de déploiement : aucune haute disponibilité automatique.
- Les descriptions sont du texte brut ; aucun HTML utilisateur n'est interprété.
- Les limites de taille des cartes et checklists sont documentées dans le contrat API.

L'activation de l'accès public et l'authentification devront faire l'objet d'une étape dédiée avant une exposition sur Internet.
