import { describe, expect, it } from 'vitest'
import { filterCards, hasFilters } from './filters'
import type { Card } from './types'
const base: Card = { id: 'a', title: 'Rédiger la synthèse', description: 'Document école', column_id: 'c', due_date: '2026-12-19', labels: ['Urgent'], checklist: [], archived: false, position: 0, created_at: '', updated_at: '' }
const options = { search: '', label: '', due: 'all' as const, archived: false }
describe('filtres de cartes', () => {
  it('recherche sans tenir compte des accents ou de la casse', () => {
    expect(filterCards([base], { ...options, search: 'ECOLE' })).toEqual([base])
    expect(filterCards([base], { ...options, search: 'introuvable' })).toEqual([])
  })
  it('combine étiquette, archive et échéance sans changer la source', () => {
    const cards = [base, { ...base, id: 'b', archived: true }, { ...base, id: 'c', due_date: null }]
    expect(filterCards(cards, { ...options, label: 'Urgent', due: 'overdue' }, '2026-12-20')).toEqual([base])
    expect(cards).toHaveLength(3)
    expect(filterCards(cards, { ...options, archived: true })).toHaveLength(1)
  })
  it('traite les dates comme des dates locales sans fuseau et limite les sept jours', () => {
    const cards = [base, { ...base, id: 'b', due_date: '2026-12-20' }, { ...base, id: 'c', due_date: '2026-12-27' }]
    expect(filterCards(cards, { ...options, due: 'soon' }, '2026-12-20').map(c => c.id)).toEqual(['b'])
  })
  it('désactive le déplacement sous tout filtre y compris les archives', () => {
    expect(hasFilters(options)).toBe(false)
    expect(hasFilters({ ...options, archived: true })).toBe(true)
    expect(hasFilters({ ...options, search: '   ' })).toBe(false)
    expect(hasFilters({ ...options, label: 'Urgent' })).toBe(true)
  })
})
