import { randomUUID } from 'node:crypto'
import { test as base, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import type { BoardDetail, Card, CardInput } from '../src/lib/types'

// Chaque scénario crée ses propres données synthétiques dans l'instance locale isolée.
// Elles sont conservées après le test pour permettre le diagnostic d'un échec.
const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await use(errors)
    expect(errors, 'Aucune exception JavaScript ne doit être levée dans la page.').toEqual([])
  }, { auto: true }],
})

function uniqueTitle(scenario: string) {
  return `E2E ${scenario} ${randomUUID().slice(0, 8)}`
}

async function createBoard(request: APIRequestContext, scenario: string): Promise<BoardDetail> {
  const response = await request.post('/api/boards', {
    data: { title: uniqueTitle(scenario), description: 'Projet synthétique de validation navigateur.', category: 'personal' },
  })
  expect(response.status()).toBe(201)
  return response.json()
}

async function readBoard(request: APIRequestContext, boardId: string): Promise<BoardDetail> {
  const response = await request.get(`/api/boards/${boardId}`)
  expect(response.status()).toBe(200)
  return response.json()
}

async function seedCard(request: APIRequestContext, board: BoardDetail, columnId: string, input: Partial<CardInput> & { title: string }): Promise<BoardDetail> {
  const response = await request.post(`/api/boards/${board.id}/cards`, {
    data: { expected_revision: board.revision, column_id: columnId, description: '', due_date: null, labels: [], checklist: [], ...input },
  })
  expect(response.status()).toBe(201)
  return response.json()
}

function findCard(board: BoardDetail, title: string): Card {
  const card = board.columns.flatMap(column => column.cards).find(card => card.title === title)
  if (!card) throw new Error(`Carte synthétique absente du tableau de test : ${title}`)
  return card
}

async function visitBoard(page: Page, board: BoardDetail) {
  await page.goto(`/?board=${board.id}`)
  await expect(page.getByRole('heading', { name: board.title, exact: true })).toBeVisible()
}

async function openCard(page: Page, card: Card) {
  await page.getByTestId(`card-${card.id}`).getByRole('button', { name: `Ouvrir ${card.title}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Détail de la carte', exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

async function pointerDrag(page: Page, source: Locator, target: Locator, handleName: string | RegExp = /^Déplacer /) {
  const handle = source.getByRole('button', { name: handleName })
  await source.scrollIntoViewIfNeeded()
  await target.scrollIntoViewIfNeeded()
  const [handleBox, sourceBox, targetBox] = await Promise.all([handle.boundingBox(), source.boundingBox(), target.boundingBox()])
  if (!handleBox || !sourceBox || !targetBox) throw new Error('La source et la cible du glisser-déposer doivent être visibles.')
  const start = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 }
  // La poignée se trouve au bord de l'élément : compenser ce décalage place
  // son centre sur la cible au lieu de viser avec la seule souris.
  const end = {
    x: start.x + targetBox.x + targetBox.width / 2 - sourceBox.x - sourceBox.width / 2,
    y: start.y + targetBox.y + targetBox.height / 2 - sourceBox.y - sourceBox.height / 2,
  }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 10, start.y + 2, { steps: 4 })
  await expect(source).toHaveClass(/dragging/)
  await page.mouse.move(end.x, end.y, { steps: 25 })
  await page.mouse.up()
}

test('créer un projet et une carte depuis les formulaires puis les retrouver après rechargement', async ({ page }) => {
  const title = uniqueTitle('création interface')
  const cardTitle = 'Préparer un exemple synthétique'
  await page.goto('/')
  await page.getByRole('button', { name: 'Nouveau projet', exact: true }).click()
  const projectDialog = page.getByRole('dialog', { name: 'Un nouveau départ', exact: true })
  await projectDialog.getByLabel('Nom du projet', { exact: true }).fill(title)
  await projectDialog.getByLabel('Catégorie', { exact: true }).selectOption('school')
  await projectDialog.getByLabel('Description', { exact: true }).fill('Projet fictif créé entièrement depuis l’interface.')
  const createdResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/boards' && response.request().method() === 'POST')
  await projectDialog.getByRole('button', { name: 'Créer le projet', exact: true }).click()
  const response = await createdResponse
  expect(response.status()).toBe(201)
  const board = await response.json() as BoardDetail
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['À faire', 'En cours', 'Terminé'])

  await page.getByTestId(`column-${board.columns[0].id}`).getByRole('button', { name: 'Ajouter une carte', exact: true }).click()
  const cardDialog = page.getByRole('dialog', { name: 'Nouvelle carte', exact: true })
  await cardDialog.getByLabel('Titre de la carte', { exact: true }).fill(cardTitle)
  await cardDialog.getByLabel('Description', { exact: true }).fill('Une carte synthétique persistante.')
  await cardDialog.getByRole('button', { name: 'Créer la carte', exact: true }).click()
  await expect(cardDialog).toBeHidden()
  await expect(page.getByRole('button', { name: `Ouvrir ${cardTitle}`, exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await page.getByRole('button', { name: `Ouvrir ${cardTitle}`, exact: true }).click()
  await expect(page.getByRole('dialog').getByLabel('Description', { exact: true })).toHaveValue('Une carte synthétique persistante.')
})

test('éditer les détails, les étiquettes, la checklist et déplacer une carte sans glisser-déposer', async ({ page, request }) => {
  let board = await createBoard(request, 'détails de carte')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Carte à compléter' })
  const card = findCard(board, 'Carte à compléter')
  await visitBoard(page, board)
  const dialog = await openCard(page, card)
  await dialog.getByLabel('Titre de la carte', { exact: true }).fill('Carte synthétique complétée')
  await dialog.getByLabel('Description', { exact: true }).fill('Description fictive avec plusieurs détails.')
  await dialog.getByLabel('Échéance', { exact: true }).fill('2099-12-31')
  await dialog.getByLabel('Étiquettes', { exact: true }).fill('Priorité, Synthèse')
  await dialog.getByLabel('Nouvelle étape', { exact: true }).fill('Rédiger une première version')
  await dialog.getByRole('button', { name: 'Ajouter l’étape', exact: true }).click()
  await dialog.getByLabel('Nouvelle étape', { exact: true }).fill('Relire la version synthétique')
  await dialog.getByRole('button', { name: 'Ajouter l’étape', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Terminer l’étape 1', exact: true }).check()
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.reload()
  const savedCard = { ...card, title: 'Carte synthétique complétée' }
  const reopened = await openCard(page, savedCard)
  await expect(reopened.getByLabel('Description', { exact: true })).toHaveValue('Description fictive avec plusieurs détails.')
  await expect(reopened.getByLabel('Échéance', { exact: true })).toHaveValue('2099-12-31')
  await expect(reopened.getByLabel('Étiquettes', { exact: true })).toHaveValue('Priorité, Synthèse')
  await expect(reopened.getByLabel('Étape 1', { exact: true })).toHaveValue('Rédiger une première version')
  await expect(reopened.getByLabel('Étape 2', { exact: true })).toHaveValue('Relire la version synthétique')
  await expect(reopened.getByRole('checkbox', { name: 'Terminer l’étape 1', exact: true })).toBeChecked()
  await expect(reopened.getByRole('checkbox', { name: 'Terminer l’étape 2', exact: true })).not.toBeChecked()
  await reopened.getByLabel('Déplacer vers', { exact: true }).selectOption(board.columns[1].id)
  await reopened.getByRole('button', { name: 'Déplacer la carte', exact: true }).click()
  await expect(reopened).toBeHidden()
  await expect(page.getByTestId(`column-${board.columns[1].id}`).getByTestId(`card-${card.id}`)).toBeVisible()
  await expect(page.getByTestId(`column-${board.columns[0].id}`).getByTestId(`card-${card.id}`)).toHaveCount(0)
})

test('filtrer les cartes puis consulter et restaurer une carte archivée', async ({ page, request }) => {
  let board = await createBoard(request, 'filtres et archives')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Rédiger la synthèse', labels: ['École'], due_date: '2001-01-01' })
  board = await seedCard(request, board, board.columns[1].id, { title: 'Préparer la présentation', labels: ['Présentation'] })
  const summary = findCard(board, 'Rédiger la synthèse')
  const presentation = findCard(board, 'Préparer la présentation')
  const summaryElement = page.getByTestId(`card-${summary.id}`)
  const presentationElement = page.getByTestId(`card-${presentation.id}`)
  await visitBoard(page, board)
  await page.getByLabel('Rechercher dans les cartes', { exact: true }).fill('SYNTHESE')
  await expect(summaryElement).toBeVisible()
  await expect(presentationElement).toHaveCount(0)
  await expect(page.getByRole('button', { name: `Déplacer ${summary.title}`, exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Effacer les filtres', exact: true }).click()
  await page.getByLabel('Filtrer par étiquette', { exact: true }).selectOption('École')
  await page.getByLabel('Filtrer par échéance', { exact: true }).selectOption('overdue')
  await expect(summaryElement).toBeVisible()
  await expect(presentationElement).toHaveCount(0)
  await page.getByLabel('Filtrer par étiquette', { exact: true }).selectOption('Présentation')
  await expect(summaryElement).toHaveCount(0)
  await expect(presentationElement).toHaveCount(0)
  await page.getByRole('button', { name: 'Effacer les filtres', exact: true }).click()
  await page.getByLabel('Filtrer par échéance', { exact: true }).selectOption('none')
  await expect(summaryElement).toHaveCount(0)
  await expect(presentationElement).toBeVisible()
  await page.getByRole('button', { name: 'Effacer les filtres', exact: true }).click()

  const dialog = await openCard(page, summary)
  await dialog.getByRole('button', { name: 'Archiver la carte', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(summaryElement).toHaveCount(0)
  await page.getByRole('button', { name: /^Archives/ }).click()
  await expect(summaryElement).toBeVisible()
  await expect(presentationElement).toHaveCount(0)
  const archivedDialog = await openCard(page, summary)
  await expect(archivedDialog.getByLabel('Titre de la carte', { exact: true })).toBeDisabled()
  await archivedDialog.getByRole('button', { name: 'Restaurer la carte', exact: true }).click()
  await expect(archivedDialog).toBeHidden()
  await expect(summaryElement).toHaveCount(0)
  await page.getByRole('button', { name: /^Archives/ }).click()
  await expect(summaryElement).toBeVisible()
  await expect(presentationElement).toBeVisible()
})

test('archiver un projet, le retrouver dans les archives puis le restaurer', async ({ page, request }) => {
  const board = await createBoard(request, 'archive de projet')
  await visitBoard(page, board)
  await page.getByRole('button', { name: 'Archiver le projet', exact: true }).click()
  const archiveDialog = page.getByRole('dialog', { name: 'Archiver ce projet ?', exact: true })
  await archiveDialog.getByRole('button', { name: 'Archiver le projet', exact: true }).click()
  await expect(archiveDialog).toBeHidden()
  await expect(page.getByText('Projet archivé', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter une carte', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Mes projets', exact: true }).click()
  await expect(page.getByRole('button', { name: `Ouvrir le projet ${board.title}`, exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Projets archivés', exact: true }).click()
  await page.getByRole('button', { name: `Ouvrir le projet ${board.title}`, exact: true }).click()
  await page.getByRole('button', { name: 'Restaurer le projet', exact: true }).click()
  const restoreDialog = page.getByRole('dialog', { name: 'Reprendre ce projet ?', exact: true })
  await restoreDialog.getByRole('button', { name: 'Restaurer le projet', exact: true }).click()
  await expect(restoreDialog).toBeHidden()
  await expect(page.getByText('Projet archivé', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId(`column-${board.columns[0].id}`).getByRole('button', { name: 'Ajouter une carte', exact: true })).toBeEnabled()
})

test('conserver toute la saisie après une réponse 503 et permettre un nouvel enregistrement', async ({ page, request }) => {
  let board = await createBoard(request, 'erreur temporaire')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Carte avant indisponibilité' })
  const card = findCard(board, 'Carte avant indisponibilité')
  await visitBoard(page, board)
  const dialog = await openCard(page, card)
  const title = 'Saisie synthétique conservée'
  await dialog.getByLabel('Titre de la carte', { exact: true }).fill(title)
  await dialog.getByLabel('Description', { exact: true }).fill('Cette description doit survivre à l’erreur.')
  await dialog.getByLabel('Échéance', { exact: true }).fill('2099-06-15')
  await dialog.getByLabel('Étiquettes', { exact: true }).fill('À conserver')
  await dialog.getByLabel('Nouvelle étape', { exact: true }).fill('Étape conservée après erreur')
  await dialog.getByRole('button', { name: 'Ajouter l’étape', exact: true }).click()
  await page.route(`**/api/boards/${board.id}/cards/${card.id}`, route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Indisponibilité synthétique temporaire.' }),
  }), { times: 1 })
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('momentanément indisponible')
  await expect(dialog.getByLabel('Titre de la carte', { exact: true })).toHaveValue(title)
  await expect(dialog.getByLabel('Description', { exact: true })).toHaveValue('Cette description doit survivre à l’erreur.')
  await expect(dialog.getByLabel('Échéance', { exact: true })).toHaveValue('2099-06-15')
  await expect(dialog.getByLabel('Étiquettes', { exact: true })).toHaveValue('À conserver')
  await expect(dialog.getByLabel('Étape 1', { exact: true })).toHaveValue('Étape conservée après erreur')
  expect(findCard(await readBoard(request, board.id), card.title).title).toBe(card.title)
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId(`card-${card.id}`).getByRole('heading', { name: title, exact: true })).toBeVisible()
  const saved = findCard(await readBoard(request, board.id), title)
  expect(saved.labels).toEqual(['À conserver'])
  expect(saved.checklist.map(item => item.text)).toEqual(['Étape conservée après erreur'])
})

test('signaler un conflit 409 réel, préserver le brouillon et réessayer avec la révision rechargée', async ({ page, request }) => {
  let board = await createBoard(request, 'conflit entre onglets')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Carte avant conflit' })
  const card = findCard(board, 'Carte avant conflit')
  await visitBoard(page, board)
  const dialog = await openCard(page, card)
  const title = 'Brouillon synthétique après conflit'
  const description = 'Le brouillon doit rester ouvert et pouvoir être réessayé.'
  const remoteDescription = 'Métadonnée synthétique modifiée depuis un autre onglet.'
  await dialog.getByLabel('Titre de la carte', { exact: true }).fill(title)
  await dialog.getByLabel('Description', { exact: true }).fill(description)
  const remoteResponse = await request.patch(`/api/boards/${board.id}`, { data: { expected_revision: board.revision, description: remoteDescription } })
  expect(remoteResponse.status()).toBe(200)
  const conflictingResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${board.id}/cards/${card.id}` && response.request().method() === 'PATCH')
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  expect((await conflictingResponse).status()).toBe(409)
  await expect(dialog.getByRole('alert')).toContainText('autre onglet')
  await expect(dialog.getByLabel('Titre de la carte', { exact: true })).toHaveValue(title)
  await expect(dialog.getByLabel('Description', { exact: true })).toHaveValue(description)
  await expect(page.getByText(remoteDescription, { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog).toBeHidden()
  const updated = await readBoard(request, board.id)
  expect(updated.revision).toBe(board.revision + 2)
  expect(updated.description).toBe(remoteDescription)
  expect(findCard(updated, title).description).toBe(description)
})

test('préserver le tableau courant quand une écriture du tableau précédent se termine après navigation', async ({ page, request }) => {
  let firstBoard = await createBoard(request, 'navigation premier tableau')
  firstBoard = await seedCard(request, firstBoard, firstBoard.columns[0].id, { title: 'Carte du premier tableau synthétique' })
  let secondBoard = await createBoard(request, 'navigation second tableau')
  secondBoard = await seedCard(request, secondBoard, secondBoard.columns[0].id, { title: 'Carte du second tableau synthétique' })
  const firstCard = firstBoard.columns[0].cards[0]
  const secondCard = secondBoard.columns[0].cards[0]
  await visitBoard(page, secondBoard)
  await page.getByRole('button', { name: 'Mes projets', exact: true }).click()
  await page.getByRole('button', { name: `Ouvrir le projet ${firstBoard.title}`, exact: true }).click()
  const dialog = await openCard(page, firstCard)
  await dialog.getByLabel('Titre de la carte', { exact: true }).fill('Carte synthétique enregistrée après navigation')

  let releaseResponse!: () => void
  let signalRequest!: () => void
  const responseGate = new Promise<void>(resolve => { releaseResponse = resolve })
  const requestReachedServer = new Promise<void>(resolve => { signalRequest = resolve })
  await page.route(`**/api/boards/${firstBoard.id}/cards/${firstCard.id}`, async route => {
    const response = await route.fetch()
    signalRequest()
    await responseGate
    await route.fulfill({ response })
  }, { times: 1 })
  const delayedResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${firstBoard.id}/cards/${firstCard.id}` && response.request().method() === 'PATCH')
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  try {
    await requestReachedServer
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Mes projets', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { name: secondBoard.title, exact: true })).toBeVisible()
  } finally {
    releaseResponse()
  }
  const response = await delayedResponse
  expect(response.status()).toBe(200)
  await response.finished()
  // Attendre le rendu consécutif à la réponse, sans imposer de temporisation réseau.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page).toHaveURL(new RegExp(`[?&]board=${secondBoard.id}(?:&|$)`))
  await expect(page.getByRole('heading', { name: secondBoard.title, exact: true })).toBeVisible()
  await expect(page.getByTestId(`card-${secondCard.id}`)).toBeVisible()
  await expect(page.getByTestId(`card-${firstCard.id}`)).toHaveCount(0)
})

test('réordonner une carte au pointeur puis la déposer dans une colonne vide', async ({ page, request }) => {
  let board = await createBoard(request, 'glisser-déposer')
  for (const title of ['Première carte synthétique', 'Deuxième carte synthétique', 'Troisième carte synthétique']) {
    board = await seedCard(request, board, board.columns[0].id, { title })
  }
  const [first, second, third] = board.columns[0].cards
  await visitBoard(page, board)
  const sourceColumn = page.getByTestId(`column-${board.columns[0].id}`)
  const targetColumn = page.getByTestId(`column-${board.columns[1].id}`)
  await pointerDrag(page, page.getByTestId(`card-${third.id}`), page.getByTestId(`card-${first.id}`))
  await expect(sourceColumn.getByRole('heading', { level: 3 })).toHaveText([third.title, first.title, second.title])
  await pointerDrag(page, page.getByTestId(`card-${third.id}`), targetColumn)
  await expect(sourceColumn.getByRole('heading', { level: 3 })).toHaveText([first.title, second.title])
  await expect(targetColumn.getByTestId(`card-${third.id}`)).toBeVisible()
  await page.reload()
  await expect(sourceColumn.getByRole('heading', { level: 3 })).toHaveText([first.title, second.title])
  await expect(targetColumn.getByRole('heading', { level: 3 })).toHaveText([third.title])
})

test('ajouter, renommer, réordonner une colonne au pointeur et par menu puis supprimer la colonne vide', async ({ page, request }) => {
  let board = await createBoard(request, 'colonnes personnalisables')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Carte synthétique conservée dans À faire' })
  board = await seedCard(request, board, board.columns[1].id, { title: 'Carte synthétique conservée dans En cours' })
  const firstCard = board.columns[0].cards[0]
  const secondCard = board.columns[1].cards[0]
  // Les quatre colonnes restent visibles : le test mesure le tri, sans dépendre
  // du défilement automatique pendant un mouvement de pointeur.
  await page.setViewportSize({ width: 1920, height: 1000 })
  await visitBoard(page, board)
  await page.getByRole('button', { name: 'Ajouter une colonne', exact: true }).click()
  const createDialog = page.getByRole('dialog', { name: 'Nouvelle colonne', exact: true })
  await createDialog.getByLabel('Nom de la colonne', { exact: true }).fill('Validation synthétique')
  const createdResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${board.id}/columns` && response.request().method() === 'POST')
  await createDialog.getByRole('button', { name: 'Créer la colonne', exact: true }).click()
  const response = await createdResponse
  expect(response.status()).toBe(201)
  const updated = await response.json() as BoardDetail
  const addedColumn = updated.columns.find(column => column.title === 'Validation synthétique')
  if (!addedColumn) throw new Error('La colonne synthétique créée doit être présente dans la réponse API.')
  const customColumn = page.getByTestId(`column-${addedColumn.id}`)
  await expect(createDialog).toBeHidden()
  await expect(customColumn).toBeVisible()
  await customColumn.getByRole('button', { name: 'Options de Validation synthétique', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Renommer la colonne', exact: true }).click()
  const renameDialog = page.getByRole('dialog', { name: 'Renommer la colonne', exact: true })
  await renameDialog.getByLabel('Nom de la colonne', { exact: true }).fill('Contrôle final synthétique')
  await renameDialog.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(renameDialog).toBeHidden()
  await expect(customColumn.getByRole('heading', { level: 2 })).toHaveText('Contrôle final synthétique')

  await pointerDrag(page, customColumn, page.getByTestId(`column-${board.columns[1].id}`), 'Réordonner Contrôle final synthétique')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['À faire', 'Contrôle final synthétique', 'En cours', 'Terminé'])
  await expect(page.getByTestId(`column-${board.columns[0].id}`).getByTestId(`card-${firstCard.id}`)).toBeVisible()
  await expect(page.getByTestId(`column-${board.columns[1].id}`).getByTestId(`card-${secondCard.id}`)).toBeVisible()
  await customColumn.getByRole('button', { name: 'Options de Contrôle final synthétique', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Déplacer à gauche', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Contrôle final synthétique', 'À faire', 'En cours', 'Terminé'])

  await customColumn.getByRole('button', { name: 'Options de Contrôle final synthétique', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Supprimer la colonne vide', exact: true }).click()
  const deleteDialog = page.getByRole('dialog', { name: 'Supprimer cette colonne ?', exact: true })
  await deleteDialog.getByRole('button', { name: 'Supprimer la colonne', exact: true }).click()
  await expect(deleteDialog).toBeHidden()
  await expect(customColumn).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['À faire', 'En cours', 'Terminé'])
  await expect(page.getByTestId(`column-${board.columns[0].id}`).getByTestId(`card-${firstCard.id}`)).toBeVisible()
  await expect(page.getByTestId(`column-${board.columns[1].id}`).getByTestId(`card-${secondCard.id}`)).toBeVisible()
})

test('garder le tableau et la navigation utilisables sur un écran mobile sans débordement du corps', async ({ page, request }) => {
  let board = await createBoard(request, 'mobile')
  board = await seedCard(request, board, board.columns[0].id, { title: 'Carte synthétique sur écran étroit', labels: ['Mobile'] })
  await page.setViewportSize({ width: 390, height: 844 })
  await visitBoard(page, board)
  const bodyOverflow = () => page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - window.innerWidth)
  await expect.poll(bodyOverflow).toBeLessThanOrEqual(1)
  await expect(page.getByTestId(`column-${board.columns[0].id}`)).toBeInViewport()
  await page.getByRole('button', { name: 'Ouvrir la navigation', exact: true }).click()
  const navigation = page.getByRole('complementary', { name: 'Navigation principale', exact: true })
  await expect(navigation).toBeInViewport()
  await navigation.getByRole('button', { name: /^Tous les projets/ }).click()
  await expect(page.getByRole('heading', { name: 'Mes projets', exact: true })).toBeVisible()
  await expect(navigation).not.toBeInViewport()
  await expect.poll(bodyOverflow).toBeLessThanOrEqual(1)
})

test('accepter une seule de deux écritures concurrentes portant la même révision PostgreSQL', async ({ request }) => {
  const board = await createBoard(request, 'écritures concurrentes')
  const titles = ['Premier titre synthétique concurrent', 'Second titre synthétique concurrent']
  const responses = await Promise.all(titles.map(title => request.patch(`/api/boards/${board.id}`, {
    data: { expected_revision: board.revision, title },
  })))
  expect(responses.map(response => response.status()).sort((left, right) => left - right)).toEqual([200, 409])
  const winner = responses.findIndex(response => response.status() === 200)
  const updated = await readBoard(request, board.id)
  expect(updated.revision).toBe(board.revision + 1)
  expect(updated.title).toBe(titles[winner])
})
