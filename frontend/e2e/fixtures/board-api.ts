import type { Page } from '@playwright/test'
import type { BoardDetail, Card, ChecklistItem, Column } from '../../src/lib/types'

const uuid = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`
export const ids = {
  board: uuid(1), columns: [10, 11, 12, 13, 14].map(uuid),
  short: uuid(100), checklist: uuid(101), target: uuid(102), archived: uuid(103),
  steps: [200, 201, 202].map(uuid),
}

export function syntheticBoard(): BoardDetail {
  const timestamp = '2026-12-23T12:00:00Z'
  const card = (id: string, columnId: string, title: string, position: number): Card => ({
    id, column_id: columnId, title, position, description: '', due_date: null,
    labels: [], checklist: [], archived: false, created_at: timestamp, updated_at: timestamp,
  })
  const checklist: ChecklistItem[] = ids.steps.map((id, index) => ({
    id, text: ['Définir le besoin fictif', 'Préparer un exemple', 'Relire la synthèse'][index], completed: index === 1,
  }))
  const columns: Column[] = ids.columns.map((id, index) => ({
    id, board_id: ids.board, title: ['À faire', 'En cours', 'Terminé', 'À relire', 'Plus tard'][index], position: index, cards: [],
  }))
  columns[0].cards = [
    card(ids.short, columns[0].id, 'Carte synthétique courte', 0),
    { ...card(ids.checklist, columns[0].id, 'Checklist synthétique', 1), checklist, due_date: '2099-12-31', labels: ['École', 'À vérifier'], description: 'Un exemple synthétique avec plusieurs lignes de description pour varier la hauteur des cartes.' },
    { ...card(ids.archived, columns[0].id, 'Archive synthétique', 2), archived: true },
  ]
  columns[1].cards = [{ ...card(ids.target, columns[1].id, 'Cible synthétique haute', 0), checklist, labels: ['Développement'], due_date: '2099-12-31', description: 'Autre exemple synthétique sur plusieurs lignes, sans données réelles.' }]
  return { id: ids.board, title: 'Tableau synthétique de déplacement', description: 'Données fictives pour les tests locaux.', category: 'school', archived: false, revision: 1, card_count: 3, created_at: timestamp, updated_at: timestamp, columns }
}

export async function installBoardApi(page: Page, options: { holdMoves?: boolean; board?: BoardDetail } = {}) {
  let state = options.board ?? syntheticBoard()
  const moves: { cardId: string; columnId: string; position: number }[] = []
  const savedChecklists: ChecklistItem[][] = []
  const columnOrders: string[][] = []
  let saveFailure = false
  let failure: 'server' | 'conflict' | null = null
  let releaseMove!: () => void
  let notifyMove!: () => void
  const gate = new Promise<void>(resolve => { releaseMove = resolve })
  const moveStarted = new Promise<void>(resolve => { notifyMove = resolve })
  if (!options.holdMoves) releaseMove()
  page.once('close', releaseMove)

  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'GET') {
      if (path === '/api/boards') return route.fulfill({ json: [{ ...state, columns: undefined }] })
      if (path === `/api/boards/${ids.board}`) return route.fulfill({ json: state })
    }
    const payload = request.postDataJSON()
    if (path.endsWith('/columns/order')) {
      columnOrders.push(payload.column_ids)
      state = { ...state, revision: state.revision + 1, columns: payload.column_ids.map((id: string, position: number) => ({ ...state.columns.find(column => column.id === id)!, position })) }
      return route.fulfill({ json: state })
    }
    const cardMatch = path.match(/\/cards\/([^/]+)(\/move)?$/)
    if (!cardMatch) return route.fulfill({ status: 501, json: { detail: 'Route synthétique non prévue.' } })
    const cardId = cardMatch[1]
    if (cardMatch[2]) {
      moves.push({ cardId, columnId: payload.column_id, position: payload.position })
      notifyMove()
      await gate
      if (failure === 'server') { failure = null; return route.fulfill({ status: 503, json: { detail: 'Indisponibilité synthétique.' } }) }
      if (failure === 'conflict') {
        failure = null
        state = { ...state, revision: state.revision + 1, description: 'Modification synthétique depuis un autre onglet.' }
        return route.fulfill({ status: 409, json: { detail: 'Révision périmée. Le tableau a changé.' } })
      }
    }
    if (payload.expected_revision !== state.revision) return route.fulfill({ status: 409, json: { detail: 'Révision périmée.' } })
    const source = state.columns.find(column => column.cards.some(card => card.id === cardId))!
    const current = source.cards.find(card => card.id === cardId)!
    if (cardMatch[2]) {
      const target = state.columns.find(column => column.id === payload.column_id)!
      for (const column of state.columns) column.cards = column.cards.filter(card => card.id !== cardId)
      const active = target.cards.filter(card => !card.archived)
      active.splice(payload.position, 0, { ...current, column_id: target.id })
      target.cards = [...active, ...target.cards.filter(card => card.archived)]
      for (const column of state.columns) column.cards.forEach((card, index) => { card.position = index })
    } else {
      if (saveFailure) { saveFailure = false; return route.fulfill({ status: 503, json: { detail: 'Indisponibilité synthétique.' } }) }
      const fields = { ...payload }
      delete fields.expected_revision
      Object.assign(current, fields)
      if (payload.checklist) savedChecklists.push(structuredClone(payload.checklist))
    }
    state = { ...state, revision: state.revision + 1 }
    return route.fulfill({ json: state })
  })
  return { moves, savedChecklists, columnOrders, moveStarted, releaseMove, failNextMove: (kind: 'server' | 'conflict') => { failure = kind }, failNextSave: () => { saveFailure = true }, state: () => structuredClone(state) }
}
