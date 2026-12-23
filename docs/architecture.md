# Mon Trello — spécification V1 validée

## Objectif et périmètre

Gestionnaire Kanban à usage individuel pour les projets d'école, d'entreprise et personnels. L'interface est en français. L'authentification est explicitement reportée : cette version est réservée à un réseau privé ou à un accès réseau restreint.

- Projets classés dans les catégories `school`, `work`, `personal` (École, Entreprise, Personnel).
- Un projet correspond à un tableau : titre, description, catégorie et archivage réversible.
- Colonnes personnalisables et réordonnables ; trois colonnes initiales : À faire, En cours, Terminé.
- Cartes : titre, description en texte brut, échéance facultative, étiquettes, checklist, archivage réversible et déplacement entre colonnes.
- Recherche et filtres côté interface, avec états vides, chargement et erreurs explicites.
- Pièces jointes, notifications, calendrier, comptes et collaboration en temps réel ne font pas partie de cette version.

## Architecture retenue

Une SPA React/TypeScript/Vite avec des composants shadcn/ui, une API REST FastAPI et PostgreSQL. Un service web Nginx sert les fichiers statiques et relaie `/api` vers FastAPI. Le Compose contient deux services permanents, `web` et `api`, ainsi qu'un service ponctuel `migrate`. Le serveur et la base PostgreSQL sont fournis séparément par Dokploy ; le Compose ne les crée pas et ne gère aucun volume PostgreSQL. Dokploy termine HTTPS et route le domaine vers `web`.

`web` rejoint les réseaux `frontend` et `backend` ; `backend` est interne au Compose. Le proxy utilise l'alias privé `mon-trello-api` sur `backend` pour joindre l'API. `api` et `migrate` rejoignent `backend` et le réseau externe partagé `dokploy-network` pour accéder à PostgreSQL. Ce réseau doit déjà exister et permettre la résolution du nom interne de la base. Si l'installation utilise un autre réseau partagé, adapter sa propriété `name` dans la déclaration `networks.dokploy` du Compose. Les [réseaux Dokploy](https://docs.dokploy.com/docs/core/networks) et les [connexions aux bases](https://docs.dokploy.com/docs/core/databases/connection) décrivent ce raccordement.

Dans Compose, `migrate` attend une connexion disponible pendant au plus 60 secondes, puis lance `alembic upgrade head`. Cette limite porte sur l'attente de disponibilité, pas sur les migrations. Son succès conditionne le démarrage de l'API ; `web` attend ensuite la readiness de l'API. Une indisponibilité persistante de la base fait échouer `migrate` sans exposer l'URL de connexion.

L'alternative consistant à servir React depuis FastAPI réduirait le nombre de conteneurs, mais couplerait les images et les cycles de construction. La séparation retenue rend les responsabilités et les vérifications plus explicites, sans infrastructure supplémentaire de cache ou de messagerie.

Les opérations d'écriture verrouillent le tableau dans une transaction. Une révision optimiste empêche les écrasements silencieux entre onglets. Les positions des colonnes et des cartes sont des entiers contigus : une réorganisation est linéaire en nombre d'éléments concernés, ce qui convient à une utilisation personnelle et simplifie l'intégrité.

Le frontend réutilise dnd-kit pour le tri au pointeur et au clavier. Un `DragOverlay` conserve la taille et le point de prise des cartes ; une prévisualisation locale déplace la carte entre les listes sans requête pendant le geste. Le dépôt envoie une seule mutation et conserve la prévisualisation pendant l'attente. Une annulation abandonne cet état local ; un échec réaffiche les données du tableau, incluant la version serveur rechargée sur 409. Les cibles des colonnes et des cartes sont distinguées pour éviter les collisions entre tris imbriqués. Le calcul de l'ordre local est linéaire en nombre de cartes et de colonnes, avec une copie des listes concernées.

L'indice d'insertion au pointeur est calculé parmi les cartes actives après retrait de la carte tenue, puis utilisé pour l'aperçu et la requête ; les rectangles masqués en dehors de la zone visible du tableau sont exclus. Le détail des cartes attend la fin d'une mutation pour s'ouvrir. Les lectures et réponses de mutation ne remplacent pas une révision plus récente du même tableau déjà affichée, y compris après navigation.

## Contrat API commun au frontend et au backend

Préfixe `/api`. Identifiants UUID sous forme de chaînes. Dates/heures de création et modification au format ISO 8601 UTC. Une échéance est une date `YYYY-MM-DD` sans heure.

Types JSON :

- `BoardSummary`: `id`, `title`, `description`, `category`, `archived`, `revision`, `card_count`, `created_at`, `updated_at`.
- `BoardDetail`: mêmes propriétés, plus `columns: Column[]`.
- `Column`: `id`, `board_id`, `title`, `position`, `cards: Card[]`.
- `Card`: `id`, `column_id`, `title`, `description`, `due_date` (date ou null), `labels: string[]`, `checklist: ChecklistItem[]`, `archived`, `position`, `created_at`, `updated_at`.
- `ChecklistItem`: `id` (UUID), `text`, `completed`.

Les collections imbriquées sont triées par position. Le détail inclut les cartes archivées ; leur affichage est contrôlé par l'interface. `card_count` compte les cartes non archivées.

Pour une checklist, l'ordre du tableau JSON fait autorité : l'indice affiché est sa position, de `0` à `N − 1` pour `N` étapes. Le réordonnancement préserve les UUID, textes et états cochés, puis sauvegarde le tableau complet avec les autres champs de la carte. Aucun champ d'indice supplémentaire ni migration n'est nécessaire pour les anciennes checklists.

| Méthode et chemin | Entrée | Réponse |
| --- | --- | --- |
| `GET /health/live` | — | `{ "status": "ok" }` |
| `GET /health/ready` | — | même réponse après vérification de la base, sinon 503 |
| `GET /boards?archived=false` | filtre booléen ; défaut false | `BoardSummary[]` |
| `POST /boards` | `title`, `description` (défaut vide), `category` | 201 `BoardDetail` avec trois colonnes initiales |
| `GET /boards/{board_id}` | — | `BoardDetail` |
| `PATCH /boards/{board_id}` | `expected_revision`, champs modifiés parmi `title`, `description`, `category`, `archived` | `BoardDetail` |
| `POST /boards/{board_id}/columns` | `expected_revision`, `title` | 201 `BoardDetail` |
| `PATCH /boards/{board_id}/columns/{column_id}` | `expected_revision`, `title` | `BoardDetail` |
| `DELETE /boards/{board_id}/columns/{column_id}?expected_revision=N` | colonne vide uniquement, cartes archivées comprises | `BoardDetail` |
| `PUT /boards/{board_id}/columns/order` | `expected_revision`, `column_ids` : permutation exacte | `BoardDetail` |
| `POST /boards/{board_id}/cards` | `expected_revision`, `column_id`, `title`, champs facultatifs de carte | 201 `BoardDetail` |
| `PATCH /boards/{board_id}/cards/{card_id}` | `expected_revision`, champs modifiés parmi `title`, `description`, `due_date`, `labels`, `checklist`, `archived` | `BoardDetail` |
| `POST /boards/{board_id}/cards/{card_id}/move` | `expected_revision`, `column_id` cible, `position` dans les cartes actives de la cible après retrait de la carte déplacée | `BoardDetail` |

Chaque écriture incrémente `revision`. Une révision périmée donne 409, une ressource absente 404, une entrée invalide 422. Le corps d'erreur utilise `detail` (chaîne ou liste standard FastAPI). Les identifiants imbriqués sont vérifiés contre leur tableau. Une écriture dans un tableau archivé est refusée, hors modification des métadonnées/restauration du tableau. Les cartes archivées ne sont pas déplaçables. Un archivage place la carte après les cartes actives ; une restauration l'ajoute à la fin des cartes actives.

Limites : titre de tableau 120 caractères, titre de colonne 80, titre de carte 200, description de tableau 5 000, description de carte 20 000, 10 étiquettes de 32 caractères, 100 éléments de checklist de 300 caractères. Les textes requis sont nettoyés aux extrémités et ne peuvent pas être vides. Les identifiants de checklist sont uniques par carte.

## Configuration et exploitation

Le backend utilise exclusivement `DATABASE_URL`, sans secret par défaut. Les schémas `postgres://` et `postgresql://` sont normalisés vers le pilote SQLAlchemy `postgresql+psycopg`. Dans Dokploy, l'exploitant renseigne l'URL interne de la base dans les variables du service Compose ; les caractères réservés du mot de passe doivent être encodés en pourcentage. Cette URL n'est pas journalisée et ne doit pas être partagée. Les migrations Alembic créent le schéma dans une base déjà existante. Les images incluent leurs configurations ; aucun bind mount de fichiers du dépôt en production.

Le frontend utilise uniquement `/api`, sans adresse de backend intégrée au build. Les données ne sont pas conservées en localStorage. Le développement hors conteneurs utilise le proxy Vite et peut conserver SQLite avec une `DATABASE_URL` explicite. Le développement avec Compose nécessite PostgreSQL externe et le réseau partagé, comme le déploiement. Les sauvegardes et restaurations relèvent du service PostgreSQL Dokploy et sont décrites dans le guide d'exploitation. Changer de Compose ne transfère pas les données d'un ancien volume vers cette base.

## Validation prévue

- API : création, validation, mutations, archivage, classement, échéances, checklist, isolation des ressources, déplacements et conflits de révision.
- Frontend : recherche/filtres et comportement des états d'erreur, plus parcours navigateur contre l'API lorsque l'environnement le permet.
- Qualité : lint, typage, tests, build frontend et vérification du Compose.
- Tests et démonstrations : données synthétiques exclusivement.

Le déploiement réel, la configuration DNS et la restauration en environnement cible restent à réaliser par l'exploitant. Aucun commit, push ni déploiement n'est autorisé par cette implémentation.
