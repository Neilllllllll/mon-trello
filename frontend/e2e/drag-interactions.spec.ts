import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { ids, installBoardApi, syntheticBoard } from './fixtures/board-api'

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await use(errors)
    expect(errors).toEqual([])
  }, { auto: true }],
})

async function openBoard(page: Page) {
  await page.goto(`/?board=${ids.board}`)
  await expect(page.getByRole('heading', { name: 'Tableau synthétique de déplacement', exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

async function startDrag(page: Page, source: Locator, handleName: string | RegExp) {
  const rect = await source.boundingBox()
  const handle = await source.getByRole('button', { name: handleName }).boundingBox()
  if (!rect || !handle) throw new Error('Source de déplacement non visible.')
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 10, start.y + 2, { steps: 4 })
  await expect(source).toHaveClass(/dragging/)
  return { rect, offset: { x: start.x - rect.x, y: start.y - rect.y } }
}

async function settleFrame(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

async function expectCards(page: Page, column: number, cardIds: string[]) {
  const cards = page.getByTestId(`column-${ids.columns[column]}`).locator('.kanban-card')
  await expect(cards).toHaveCount(cardIds.length)
  await expect.poll(() => cards.evaluateAll(elements => elements.map(element => element.getAttribute('data-testid')))).toEqual(cardIds.map(id => `card-${id}`))
}

async function dropOn(page: Page, cardId: string, target: Locator, fraction = .5) {
  const rect = await target.boundingBox()
  if (!rect) throw new Error('Cible absente.')
  await startDrag(page, page.getByTestId(`card-${cardId}`), /^Déplacer /)
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height * fraction, { steps: 20 })
  await settleFrame(page)
  // Follow the visible target if the preview made room for the held card.
  if (await target.count()) {
    const visible = await target.boundingBox()
    if (visible) await page.mouse.move(visible.x + visible.width / 2, visible.y + visible.height * fraction, { steps: 10 })
  }
  await settleFrame(page)
  await page.mouse.up()
}

test('la carte garde ses dimensions et son point de prise pendant le suivi du pointeur', async ({ page }) => {
  await installBoardApi(page)
  await openBoard(page)
  const source = page.getByTestId(`card-${ids.short}`)
  const target = await page.getByTestId(`card-${ids.target}`).boundingBox()
  if (!target) throw new Error('Cible absente.')
  const { rect, offset } = await startDrag(page, source, /^Déplacer /)
  const overlay = page.getByTestId('card-drag-overlay')
  await expect(overlay).toBeVisible()
  for (const point of [{ x: target.x + 35, y: target.y + 20 }, { x: target.x + target.width / 2, y: target.y + target.height - 15 }, { x: rect.x + offset.x, y: rect.y + offset.y + 50 }]) {
    await page.mouse.move(point.x, point.y, { steps: 15 })
    await settleFrame(page)
    const current = await overlay.boundingBox()
    if (!current) throw new Error('Aperçu absent pendant le déplacement.')
    expect(Math.abs(current.width - rect.width)).toBeLessThan(2)
    expect(Math.abs(current.height - rect.height)).toBeLessThan(2)
    expect(Math.abs(current.x + offset.x - point.x)).toBeLessThan(3)
    expect(Math.abs(current.y + offset.y - point.y)).toBeLessThan(3)
  }
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('la checklist se réordonne au pointeur avec indices depuis zéro et sauvegarde des états', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  await page.getByRole('button', { name: 'Ouvrir Checklist synthétique', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Détail de la carte', exact: true })
  const source = dialog.getByTestId(`checklist-item-${ids.steps[2]}`)
  await expect(source.getByRole('button', { name: /Réordonner l’étape 2/ })).toBeVisible()
  const target = await dialog.getByTestId(`checklist-item-${ids.steps[0]}`).boundingBox()
  if (!target) throw new Error('Étape cible absente.')
  await startDrag(page, source, /Réordonner l’étape 2/)
  await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 20 })
  await page.mouse.up()
  await expect(dialog.getByTestId('checklist-index')).toHaveText(['0', '1', '2'])
  await expect(dialog.getByLabel('Étape 0', { exact: true })).toHaveValue('Relire la synthèse')
  await expect(dialog.getByRole('checkbox', { name: 'Terminer l’étape 2', exact: true })).toBeChecked()
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(api.savedChecklists.at(-1)?.map(item => item.id)).toEqual([ids.steps[2], ids.steps[0], ids.steps[1]])
  expect(api.savedChecklists.at(-1)?.map(item => item.completed)).toEqual([false, false, true])
  await page.reload()
  await page.getByRole('button', { name: 'Ouvrir Checklist synthétique', exact: true }).click()
  await expect(page.getByLabel('Étape 0', { exact: true })).toHaveValue('Relire la synthèse')
})

test('la checklist se trie au clavier et Échap annule sans fermer ni enregistrer', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  await page.getByRole('button', { name: 'Ouvrir Checklist synthétique', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const handle = dialog.getByRole('button', { name: 'Réordonner l’étape 2', exact: true })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  await settleFrame(page)
  await page.keyboard.press('ArrowUp')
  await settleFrame(page)
  await page.keyboard.press('ArrowUp')
  await settleFrame(page)
  await page.keyboard.press('Escape')
  await expect(handle).not.toHaveAttribute('aria-pressed', 'true')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Étape 0', { exact: true })).toHaveValue('Définir le besoin fictif')
  expect(api.savedChecklists).toHaveLength(0)
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  await settleFrame(page)
  await page.keyboard.press('ArrowUp')
  await settleFrame(page)
  await page.keyboard.press('ArrowUp')
  await settleFrame(page)
  await page.keyboard.press('Space')
  await expect(dialog.getByLabel('Étape 0', { exact: true })).toHaveValue('Relire la synthèse')
  await dialog.getByLabel('Étape 0', { exact: true }).fill('Texte synthétique réordonné')
  await dialog.getByRole('checkbox', { name: 'Terminer l’étape 0', exact: true }).check()
  await expect(dialog.locator('.dragging')).toHaveCount(0)
  api.failNextSave()
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByLabel('Étape 0', { exact: true })).toHaveValue('Texte synthétique réordonné')
  await expect(dialog.getByRole('checkbox', { name: 'Terminer l’étape 0', exact: true })).toBeChecked()
  await dialog.getByRole('button', { name: 'Enregistrer la carte', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(api.savedChecklists[0].map(item => item.id)).toEqual([ids.steps[2], ids.steps[0], ids.steps[1]])
})

test('les cartes se réordonnent vers le bas puis le haut dans la même colonne', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  await dropOn(page, ids.short, page.getByTestId(`card-${ids.checklist}`), .8)
  await expectCards(page, 0, [ids.checklist, ids.short])
  await expect.poll(() => api.moves.length).toBe(1)
  expect(api.moves[0]).toEqual({ cardId: ids.short, columnId: ids.columns[0], position: 1 })
  await dropOn(page, ids.short, page.getByTestId(`card-${ids.checklist}`), .15)
  await expectCards(page, 0, [ids.short, ids.checklist])
  await expect.poll(() => api.moves.length).toBe(2)
  expect(api.moves[1].position).toBe(0)
  expect(api.state().columns[0].cards.at(-1)?.id).toBe(ids.archived)
})

for (const [label, fraction, expected] of [['avant', .1, [ids.short, ids.target]], ['après', .9, [ids.target, ids.short]]] as const) {
  test(`une carte peut être déposée ${label} une carte d’une autre colonne`, async ({ page }) => {
    const api = await installBoardApi(page)
    await openBoard(page)
    await dropOn(page, ids.short, page.getByTestId(`card-${ids.target}`), fraction)
    await expectCards(page, 1, [...expected])
    await expectCards(page, 0, [ids.checklist])
    expect(api.moves).toHaveLength(1)
    expect(api.moves[0].position).toBe(expected.indexOf(ids.short))
    await page.reload()
    await expectCards(page, 1, [...expected])
  })
}

test('le dépôt dans une colonne vide conserve l’aperçu pendant la réponse réseau', async ({ page }) => {
  const api = await installBoardApi(page, { holdMoves: true })
  await openBoard(page)
  await dropOn(page, ids.checklist, page.getByTestId(`column-${ids.columns[2]}`).locator('.column-empty'))
  await api.moveStarted
  await expectCards(page, 2, [ids.checklist])
  await expect(page.getByTestId('card-drag-overlay')).toBeHidden()
  expect(api.moves).toHaveLength(1)
  expect(api.state().columns[2].cards).toHaveLength(0)
  api.releaseMove()
  await expect.poll(() => api.state().columns[2].cards.length).toBe(1)
  await expectCards(page, 2, [ids.checklist])
})

for (const cancellation of ['Escape', 'hors du tableau'] as const) {
  test(`le déplacement des cartes s’annule avec ${cancellation}`, async ({ page }) => {
    const api = await installBoardApi(page)
    await openBoard(page)
    await startDrag(page, page.getByTestId(`card-${ids.short}`), /^Déplacer /)
    const target = await page.getByTestId(`card-${ids.target}`).boundingBox()
    if (!target) throw new Error('Cible absente.')
    await page.mouse.move(target.x + 80, target.y + 10, { steps: 20 })
    await expect(page.getByTestId(`column-${ids.columns[1]}`).getByTestId(`card-${ids.short}`)).toBeVisible()
    if (cancellation === 'Escape') await page.keyboard.press('Escape')
    else await page.mouse.move(1100, 200, { steps: 10 })
    await page.mouse.up()
    await expectCards(page, 0, [ids.short, ids.checklist])
    await expectCards(page, 1, [ids.target])
    expect(api.moves).toHaveLength(0)
  })
}

for (const kind of ['server', 'conflict'] as const) {
  test(`un refus ${kind} restaure un tableau cohérent sans dupliquer la carte`, async ({ page }) => {
    const api = await installBoardApi(page)
    api.failNextMove(kind)
    await openBoard(page)
    await dropOn(page, ids.short, page.getByTestId(`column-${ids.columns[2]}`).locator('.column-empty'))
    await expect(page.getByRole('alert')).toBeVisible()
    await expectCards(page, 0, [ids.short, ids.checklist])
    await expectCards(page, 2, [])
    expect(api.moves).toHaveLength(1)
    if (kind === 'conflict') await expect(page.getByText('Modification synthétique depuis un autre onglet.', { exact: true })).toBeVisible()
  })
}

test('une réponse tardive ne rouvre pas le tableau après navigation', async ({ page }) => {
  const api = await installBoardApi(page, { holdMoves: true })
  await openBoard(page)
  await dropOn(page, ids.short, page.getByTestId(`column-${ids.columns[2]}`).locator('.column-empty'))
  await api.moveStarted
  await page.getByRole('button', { name: 'Mes projets', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mes projets', exact: true })).toBeVisible()
  api.releaseMove()
  await expect.poll(() => api.state().revision).toBe(2)
  await expect(page.getByRole('heading', { name: 'Mes projets', exact: true })).toBeVisible()
})

test('le défilement horizontal ne décale pas la carte tenue et permet un dépôt lointain', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  const { rect, offset } = await startDrag(page, page.getByTestId(`card-${ids.checklist}`), /^Déplacer /)
  await page.locator('.kanban-columns').evaluate(element => { element.scrollLeft = element.scrollWidth })
  const target = await page.getByTestId(`column-${ids.columns[4]}`).locator('.column-empty').boundingBox()
  if (!target) throw new Error('Dernière colonne absente.')
  const point = { x: target.x + target.width / 2, y: target.y + target.height / 2 }
  await page.mouse.move(point.x, point.y, { steps: 25 })
  await settleFrame(page)
  const overlay = await page.getByTestId('card-drag-overlay').boundingBox()
  if (!overlay) throw new Error('Aperçu absent après défilement.')
  expect(Math.abs(overlay.x + offset.x - point.x)).toBeLessThan(3)
  expect(Math.abs(overlay.y + offset.y - point.y)).toBeLessThan(3)
  expect(Math.abs(overlay.height - rect.height)).toBeLessThan(2)
  await page.mouse.up()
  await expectCards(page, 4, [ids.checklist])
  expect(api.moves).toHaveLength(1)
})

test('les cartes et les colonnes restent déplaçables au clavier', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  await page.getByRole('button', { name: 'Déplacer Carte synthétique courte', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(page.getByTestId(`card-${ids.short}`)).toHaveClass(/dragging/)
  await settleFrame(page)
  await page.keyboard.press('ArrowDown')
  await settleFrame(page)
  await page.keyboard.press('Space')
  await expectCards(page, 0, [ids.checklist, ids.short])
  await page.getByRole('button', { name: 'Réordonner À faire', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(page.getByTestId(`column-${ids.columns[0]}`)).toHaveClass(/dragging/)
  await settleFrame(page)
  await page.keyboard.press('ArrowRight')
  await settleFrame(page)
  await page.keyboard.press('Space')
  await expect.poll(() => api.columnOrders.length).toBe(1)
  expect(api.columnOrders[0].slice(0, 2)).toEqual([ids.columns[1], ids.columns[0]])
})

test('les filtres et les archives gardent leurs restrictions de déplacement', async ({ page }) => {
  await installBoardApi(page)
  await openBoard(page)
  await page.getByRole('textbox', { name: 'Rechercher dans les cartes', exact: true }).fill('synthétique')
  await expect(page.getByRole('button', { name: /^Déplacer / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Effacer les filtres', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Déplacer / })).toHaveCount(3)
  await page.getByRole('button', { name: /Archives 1/ }).click()
  await expect(page.getByRole('button', { name: /^Déplacer / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ouvrir Archive synthétique', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Titre de la carte', exact: true })).toBeDisabled()
})

test('une checklist longue reste triable après défilement dans la fenêtre', async ({ page }) => {
  const board = syntheticBoard()
  const items = Array.from({ length: 25 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index + 300).padStart(12, '0')}`, text: `Exemple synthétique ${index}`, completed: index === 0 }))
  board.columns[0].cards[1].checklist = items
  await installBoardApi(page, { board })
  await openBoard(page)
  await page.getByRole('button', { name: 'Ouvrir Checklist synthétique', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const source = dialog.getByTestId(`checklist-item-${items[0].id}`)
  await source.scrollIntoViewIfNeeded()
  await startDrag(page, source, /Réordonner l’étape 0/)
  const target = dialog.getByTestId(`checklist-item-${items[24].id}`)
  await target.scrollIntoViewIfNeeded()
  const rect = await target.boundingBox()
  if (!rect) throw new Error('Dernière étape absente.')
  await page.mouse.move(rect.x + 20, rect.y + rect.height / 2, { steps: 20 })
  await settleFrame(page)
  await page.mouse.up()
  await expect(dialog.getByLabel('Étape 24', { exact: true })).toHaveValue(items[0].text)
  await expect(dialog.getByRole('checkbox', { name: 'Terminer l’étape 24', exact: true })).toBeChecked()
  await expect(dialog.getByTestId('checklist-index')).toHaveText(items.map((_, index) => String(index)))
})

test('le clavier déplace une carte vers une colonne vide', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  const handle = page.getByRole('button', { name: 'Déplacer Cible synthétique haute', exact: true })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  await settleFrame(page)
  await page.keyboard.press('ArrowRight')
  await settleFrame(page)
  await expectCards(page, 2, [ids.target])
  await page.keyboard.press('Space')
  await expectCards(page, 2, [ids.target])
  await expectCards(page, 1, [])
  expect(api.moves).toHaveLength(1)
})

test('reprendre puis déposer une carte à sa place n’envoie aucune mutation', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  await startDrag(page, page.getByTestId(`card-${ids.short}`), /^Déplacer /)
  await page.mouse.up()
  await expect(page.getByTestId('card-drag-overlay')).toBeHidden()
  await expectCards(page, 0, [ids.short, ids.checklist])
  expect(api.moves).toHaveLength(0)
})

test('la prévisualisation et le dépôt concordent avant de franchir le milieu d’une carte', async ({ page }) => {
  const api = await installBoardApi(page)
  await openBoard(page)
  const source = page.getByTestId(`card-${ids.short}`)
  const target = await page.getByTestId(`card-${ids.checklist}`).boundingBox()
  if (!target) throw new Error('Cible absente.')
  const { rect } = await startDrag(page, source, /^Déplacer /)
  await page.mouse.move(target.x + 80, target.y + target.height / 4, { steps: 20 })
  await settleFrame(page)
  await expect.poll(async () => Math.abs((await source.boundingBox())!.y - rect.y)).toBeLessThan(2)
  await page.mouse.up()
  await expectCards(page, 0, [ids.short, ids.checklist])
  expect(api.moves).toHaveLength(0)
})

for (const scenario of ['avant la troisième', 'après la première', 'entre deux cartes'] as const) {
  test(`insertion intermédiaire ${scenario} dans une liste de trois cartes`, async ({ page }) => {
    const board = syntheticBoard()
    const third = { ...board.columns[0].cards[0], id: '00000000-0000-4000-8000-000000000104', title: 'Troisième carte fictive', position: 2 }
    board.columns[0].cards.splice(2, 0, third)
    board.columns[0].cards[3].position = 3
    const api = await installBoardApi(page, { board })
    await openBoard(page)
    const sourceId = scenario === 'après la première' ? third.id : ids.short
    const targetId = scenario === 'après la première' ? ids.short : third.id
    const rect = await page.getByTestId(`card-${targetId}`).boundingBox()
    if (!rect) throw new Error('Cible absente.')
    await startDrag(page, page.getByTestId(`card-${sourceId}`), /^Déplacer /)
    const y = scenario === 'entre deux cartes' ? rect.y - 5 : rect.y + rect.height * (scenario === 'après la première' ? .75 : .25)
    await page.mouse.move(rect.x + 80, y, { steps: 20 })
    await settleFrame(page)
    await page.mouse.up()
    const expected = scenario === 'après la première' ? [ids.short, third.id, ids.checklist] : [ids.checklist, ids.short, third.id]
    await expectCards(page, 0, expected)
    expect(api.moves).toHaveLength(1)
    expect(api.moves[0].position).toBe(1)
  })
}

test('les cartes masquées après défilement ne sont pas des cibles hors du tableau', async ({ page }) => {
  const board = syntheticBoard()
  const [card] = board.columns[0].cards.splice(0, 1)
  board.columns[4].cards.push({ ...card, column_id: ids.columns[4], position: 0 })
  const api = await installBoardApi(page, { board })
  await openBoard(page)
  await page.locator('.kanban-columns').evaluate(element => { element.scrollLeft = element.scrollWidth })
  const hidden = await page.getByTestId(`card-${ids.checklist}`).boundingBox()
  if (!hidden) throw new Error('Rectangle de la carte masquée absent.')
  await startDrag(page, page.getByTestId(`card-${ids.short}`), /^Déplacer /)
  await page.mouse.move(40, hidden.y + 20, { steps: 20 })
  await page.mouse.up()
  await expectCards(page, 4, [ids.short])
  expect(api.moves).toHaveLength(0)
})

test('le détail des cartes reste bloqué pendant une mutation', async ({ page }) => {
  const api = await installBoardApi(page, { holdMoves: true })
  await openBoard(page)
  await dropOn(page, ids.short, page.getByTestId(`column-${ids.columns[2]}`).locator('.column-empty'))
  await api.moveStarted
  await expect(page.getByRole('button', { name: 'Ouvrir Carte synthétique courte', exact: true })).toBeDisabled()
  api.releaseMove()
  await expect(page.getByRole('button', { name: 'Ouvrir Carte synthétique courte', exact: true })).toBeEnabled()
})
