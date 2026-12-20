import type { Card } from './types'
export type DueFilter = 'all' | 'overdue' | 'today' | 'soon' | 'none'
export interface Filters { search: string; label: string; due: DueFilter; archived: boolean }
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function filterCards(cards: Card[], filters: Filters, today = localDate()): Card[] {
  const end = new Date(`${today}T12:00:00`)
  end.setDate(end.getDate() + 7)
  const weekEnd = localDate(end)
  const query = normalize(filters.search.trim())
  return cards.filter(card => {
    if (card.archived !== filters.archived) return false
    if (query && !normalize(`${card.title} ${card.description} ${card.labels.join(' ')}`).includes(query)) return false
    if (filters.label && !card.labels.includes(filters.label)) return false
    if (filters.due === 'none') return card.due_date === null
    if (filters.due === 'overdue') return card.due_date !== null && card.due_date < today
    if (filters.due === 'today') return card.due_date === today
    if (filters.due === 'soon') return card.due_date !== null && card.due_date >= today && card.due_date < weekEnd
    return true
  })
}
export function hasFilters(filters: Filters) {
  return !!(filters.search.trim() || filters.label || filters.due !== 'all' || filters.archived)
}
export function formatDate(date: string) {
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`))
}
