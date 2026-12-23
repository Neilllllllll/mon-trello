# Checklist et cartes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Réordonner les étapes au pointeur/clavier avec indices depuis zéro et rendre le déplacement des cartes stable et fluide.

**Architecture:** Contextes dnd-kit existants, aperçus flottants de dimensions stables, ordre JSON conservé. Le backend et le contrat API restent identiques.

**Tech Stack:** React, TypeScript, dnd-kit, Vitest/Testing Library, Playwright, pytest.

**Spec:** [Périmètre validé](../specs/2026-12-23-checklist-card-drag-design.md).

## Global Constraints

- Aucun commit ni push ; branche locale dédiée et état Git initial propre.
- Aucune nouvelle dépendance ni migration SQL.
- Aucune donnée réelle ni connexion à la base d'exploitation ; reproductions avec API interceptée et fixtures synthétiques.
- Maintenir les restrictions des archives et des filtres ainsi que la gestion des conflits de révision.

## Review Focus

- Carte courte passant au-dessus d'une grande carte/colonne : taille et point de prise stables.
- Annulation, dépôt hors cible ou erreur HTTP : aucune disparition ni duplication et pas de confirmation fictive de sauvegarde.
- Réponse retardée puis navigation/conflit : ne pas écraser le tableau sélectionné ou une révision plus récente.
- Checklist réordonnée puis modifiée/supprimée : conserver les UUID et états cochés, indices contigus depuis zéro.
- Colonnes vides/remplies, défilement et clavier : cibler la bonne liste et conserver les actions accessibles.

### Task 1: Reproduction et checklist

**Files:** `frontend/src/components/checklist-editor.tsx`, `frontend/src/components/forms.tsx`, `frontend/src/components/forms.test.tsx`, `frontend/src/index.css`, `frontend/e2e/drag-interactions.spec.ts`.

**Interfaces:** Le composant de checklist reçoit `items: ChecklistItem[]`, `disabled: boolean` et `onChange(items)` ; les objets restent `{id, text, completed}`. Le formulaire transmet le nouvel ordre à `onSave`.

- [x] Reproduire le défaut sur le code actuel dans Chromium avec une API synthétique, puis enregistrer les mesures de dimensions/suivi.
- [x] Vérifier indices et poignée avec des tests initialement rouges ; compléter les parcours pointeur/clavier, annulation et sauvegarde du brouillon.
- [x] Implémenter les poignées, l'aperçu et les indices avec dnd-kit ; préserver saisie et cases cochées.
- [x] Exécuter `npm run test` et les parcours checklist concernés jusqu'au vert.

### Task 2: Déplacement des cartes

**Files:** `frontend/src/App.tsx`, `frontend/src/App.test.tsx`, `frontend/src/components/kanban.tsx`, `frontend/src/components/card-content.tsx`, `frontend/src/lib/kanban-order.ts`, `frontend/src/lib/kanban-order.test.ts`, `frontend/src/index.css`, `frontend/e2e/drag-interactions.spec.ts`.

**Interfaces:** L'ordre local utilise les mêmes `Column[]`/`Card` que le serveur ; le dépôt envoie toujours `POST /cards/{id}/move` avec `column_id` et `position` parmi les cartes actives, après retrait de la carte déplacée. `Mutate` continue à gérer révision, erreur et rechargement 409.

- [x] Écrire les tests rouges des positions locales, de l'aperçu, des dimensions et du maintien visuel pendant une réponse retardée.
- [x] Ajouter l'overlay stable, la sélection de cibles par type et la prévisualisation locale avec annulation/restauration.
- [x] Vérifier pointeur, clavier, défilement, colonnes et erreurs 503/409 ; conserver le comportement des menus et filtres.

### Task 3: Validation finale et documentation

**Files:** `backend/tests/test_api.py`, `frontend/e2e/kanban.spec.ts`, `README.md`, `docs/architecture.md`.

- [x] Ajouter un test API de conservation de l'ordre de checklist après sauvegarde/relecture.
- [x] Adapter les anciennes attentes de libellés de checklist à la numérotation depuis zéro.
- [x] Exécuter les suites frontend et backend, le lint et le build ; exécuter les tests navigateur synthétiques.
- [x] Mettre à jour uniquement l'usage des checklists et la description du déplacement ; ne pas modifier la configuration de déploiement.
- [x] Faire relire l'ensemble, corriger les défauts importants puis fournir le bilan avec les limites de validation.

## Exécution

La proposition révisée a été explicitement validée. Exécution dans cette session sans nouvelle approbation intermédiaire, sans commit ni push. Les dépendances verrouillées et Chromium sont restaurés uniquement pour les tests locaux déjà autorisés.

Validation finale : 81 tests backend, 17 tests unitaires frontend et 35 parcours Chromium réussis, avec lint Python/TypeScript et build verts. Les parcours réels utilisent une base PostgreSQL 18 éphémère ; les régressions géométriques interceptent l’API avec des données synthétiques. Quatre constats importants de la revue indépendante ont été reproduits puis corrigés (insertion intermédiaire, limites visibles, révisions tardives et détail pendant sauvegarde). Aucun constat critique ou mineur restant. Aucun commit ni push.
