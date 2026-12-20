export type Category = 'school' | 'work' | 'personal'
export const categories: Record<Category, { label: string; color: string }> = {
  school: { label: 'École', color: 'var(--category-school)' },
  work: { label: 'Entreprise', color: 'var(--category-work)' },
  personal: { label: 'Personnel', color: 'var(--category-personal)' },
}
export interface ChecklistItem { id: string; text: string; completed: boolean }
export interface Card {
  id: string; column_id: string; title: string; description: string; due_date: string | null;
  labels: string[]; checklist: ChecklistItem[]; archived: boolean; position: number;
  created_at: string; updated_at: string;
}
export interface Column { id: string; board_id: string; title: string; position: number; cards: Card[] }
export interface BoardSummary {
  id: string; title: string; description: string; category: Category; archived: boolean;
  revision: number; card_count: number; created_at: string; updated_at: string;
}
export interface BoardDetail extends BoardSummary { columns: Column[] }
export type CardInput = Pick<Card, 'title' | 'description' | 'due_date' | 'labels' | 'checklist'>
export type BoardInput = Pick<BoardSummary, 'title' | 'description' | 'category'>
