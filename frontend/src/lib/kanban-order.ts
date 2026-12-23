import type { Column } from './types'

export interface CardPlacement { columnId: string; position: number }

export function cardPlacement(columns: Column[], cardId: string): CardPlacement | null {
  for (const column of columns) {
    const position = column.cards.filter(card => !card.archived).findIndex(card => card.id === cardId)
    if (position >= 0) return { columnId: column.id, position }
  }
  return null
}

export function moveCardPreview(columns: Column[], cardId: string, placement: CardPlacement): Column[] {
  const source = cardPlacement(columns, cardId)
  const target = columns.find(column => column.id === placement.columnId)
  if (!source || !target) return columns
  const available = target.cards.filter(card => !card.archived && card.id !== cardId)
  if (!Number.isInteger(placement.position) || placement.position < 0 || placement.position > available.length) return columns
  if (source.columnId === placement.columnId && source.position === placement.position) return columns
  const card = columns.find(column => column.id === source.columnId)!.cards.find(card => card.id === cardId)!
  return columns.map(column => {
    if (column.id !== source.columnId && column.id !== placement.columnId) return column
    const active = column.cards.filter(card => !card.archived && card.id !== cardId)
    if (column.id === placement.columnId) active.splice(placement.position, 0, { ...card, column_id: column.id })
    const cards = [...active, ...column.cards.filter(card => card.archived)]
      .map((card, position) => card.position === position ? card : { ...card, position })
    return { ...column, cards }
  })
}
