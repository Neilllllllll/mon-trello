# Réordonnancement des checklists et déplacement des cartes

## Périmètre validé

- Chaque étape de checklist dispose d'une poignée de glisser-déposer et d'un indice visible à partir de zéro.
- Les indices suivent la position de l'étape après ajout, suppression et réordonnancement.
- Le texte, l'identifiant et l'état coché suivent l'étape déplacée. L'ordre est sauvegardé dans le tableau JSON existant, sans ajouter de champ `position` ni modifier le contrat API.
- Le déplacement des étapes est également utilisable au clavier ; Échap annule le geste.
- Les cartes doivent suivre le pointeur avec des dimensions et un point de prise stables, y compris au-dessus de cartes de hauteurs différentes et pendant le défilement.
- Le tableau prévisualise la destination ; le dépôt réalise une seule mutation. L'annulation et les erreurs réseau/conflits doivent ramener à un état cohérent.

## Intégration retenue

Réutiliser les bibliothèques dnd-kit déjà présentes. Pour la checklist, un composant dédié encapsule le contexte de tri, les poignées et l'aperçu flottant ; le formulaire garde son brouillon et sauvegarde le tableau ordonné comme aujourd'hui.

Pour le Kanban, séparer le contenu visuel d'une carte de son enveloppe sortable afin de réutiliser le même rendu dans un `DragOverlay`. Éviter la mise à l'échelle de la carte tenue et les transitions qui retardent le suivi du pointeur. Distinguer les collisions des colonnes et des cartes. Les déplacements locaux sont indépendants du temps de réponse HTTP et restent annulables.

L'alternative consistant à ajouter une propriété d'indice au JSON serait redondante avec l'ordre du tableau et demanderait une compatibilité supplémentaire pour les checklists existantes. Les boutons de réordonnancement ont été remplacés par des poignées de drag conformément à l'annotation utilisateur. Aucune nouvelle bibliothèque ou migration SQL n'est prévue.

## Robustesse et vérification

Reproduire d'abord le suivi du pointeur sur un tableau synthétique. Conserver des tests qui vérifient les dimensions et le déplacement pendant le geste, pas seulement la position après dépôt. Couvrir les déplacements dans les deux sens, entre colonnes remplies/vides, le défilement, l'annulation, le clavier et une réponse serveur retardée ou refusée. Les filtres et archives gardent leurs restrictions existantes.

Le backend est inchangé ; un test de non-régression vérifiera la conservation de l'ordre et des identifiants de checklist après sauvegarde/relecture.

Aucune donnée réelle, connexion à la base d'exploitation, opération de déploiement, commit ou push ne fait partie de cette implémentation.
