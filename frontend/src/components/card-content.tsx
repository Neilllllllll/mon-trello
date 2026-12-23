import { memo } from 'react'
import { Archive, CalendarDays, CheckSquare } from 'lucide-react'
import { formatDate, localDate } from '@/lib/filters'
import type { Card } from '@/lib/types'

export const CardContent = memo(function CardContent({ card }: { card: Card }) {
  const completed = card.checklist.filter(item => item.completed).length
  return <>
    {!!card.labels.length && <div className="card-labels">{card.labels.map((label, index) => <span className={`label-chip label-${index % 4}`} key={label}>{label}</span>)}</div>}
    <h3>{card.title}</h3>
    {card.description && <p className="card-description">{card.description}</p>}
    {(card.due_date || card.checklist.length > 0 || card.archived) && <div className="card-meta">{card.due_date && <span className={card.due_date < localDate() ? 'overdue' : ''}><CalendarDays size={13} />{formatDate(card.due_date)}</span>}{card.checklist.length > 0 && <span className={completed === card.checklist.length ? 'complete' : ''}><CheckSquare size={13} />{completed}/{card.checklist.length}</span>}{card.archived && <span><Archive size={13} />Archivée</span>}</div>}
  </>
})
