import { describe, expect, it } from 'vitest'
import { cardPlacement, moveCardPreview } from './kanban-order'
import type { Card, Column } from './types'

function fixture(): Column[] {
  const card = (id: string, position: number, archived = false): Card => ({
    id, position, archived, column_id: 'a', title: id, description: '', due_date: null,
    labels: [], checklist: [], created_at: '', updated_at: '',
  })
  return [
    { id: 'a', board_id: 'board', title: 'Source', position: 0, cards: [card('one', 0), card('two', 1), card('three', 2), card('archive', 3, true)] },
    { id: 'b', board_id: 'board', title: 'Cible', position: 1, cards: [{ ...card('target', 0), column_id: 'b' }] },
    { id: 'c', board_id: 'board', title: 'Vide', position: 2, cards: [] },
  ]
}

describe('ordre local des cartes', () => {
  it('réordonne vers le bas puis le haut en gardant les archives après les cartes actives', () => {
    const columns = fixture()
    const down = moveCardPreview(columns, 'one', { columnId: 'a', position: 2 })
    expect(down[0].cards.map(card => card.id)).toEqual(['two', 'three', 'one', 'archive'])
    const up = moveCardPreview(down, 'one', { columnId: 'a', position: 0 })
    expect(up[0].cards.map(card => card.id)).toEqual(['one', 'two', 'three', 'archive'])
    expect(columns[0].cards.map(card => card.id)).toEqual(['one', 'two', 'three', 'archive'])
    expect(down[0].cards.map(card => card.position)).toEqual([0, 1, 2, 3])
  })
  it('transfère une carte sans duplication ni mutation et conserve les colonnes non concernées', () => {
    const columns = fixture()
    const result = moveCardPreview(columns, 'two', { columnId: 'b', position: 1 })
    expect(result[0].cards.map(card => card.id)).toEqual(['one', 'three', 'archive'])
    expect(result[1].cards.map(card => card.id)).toEqual(['target', 'two'])
    expect(result[1].cards[1].column_id).toBe('b')
    expect(cardPlacement(result, 'two')).toEqual({ columnId: 'b', position: 1 })
    expect(columns[0].cards[1].column_id).toBe('a')
    expect(result[2]).toBe(columns[2])
  })
  it('déplace vers une colonne vide et ignore une carte archivée', () => {
    const columns = fixture()
    const result = moveCardPreview(columns, 'three', { columnId: 'c', position: 0 })
    expect(result[2].cards.map(card => card.id)).toEqual(['three'])
    expect(moveCardPreview(columns, 'archive', { columnId: 'b', position: 0 })).toBe(columns)
    expect(cardPlacement(columns, 'archive')).toBeNull()
  })
  it('conserve la même référence pour un dépôt inchangé ou invalide', () => {
    const columns = fixture()
    expect(moveCardPreview(columns, 'two', { columnId: 'a', position: 1 })).toBe(columns)
    expect(moveCardPreview(columns, 'absent', { columnId: 'b', position: 0 })).toBe(columns)
    expect(moveCardPreview(columns, 'one', { columnId: 'absent', position: 0 })).toBe(columns)
    expect(moveCardPreview(columns, 'one', { columnId: 'b', position: 2 })).toBe(columns)
  })
})
