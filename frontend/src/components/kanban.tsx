import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, KeyboardSensor, closestCorners, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent, type KeyboardCoordinateGetter } from '@dnd-kit/core'
import { SortableContext, useSortable, horizontalListSortingStrategy, verticalListSortingStrategy, sortableKeyboardCoordinates, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Archive, ArrowLeft, ArrowLeftToLine, ArrowRightToLine, GripVertical, ListFilter, MoreHorizontal, Plus, Search, Settings2, Trash2, X } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Badge } from './ui/badge'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { CardEditor, ConfirmDialog, TextEditor } from './forms'
import { filterCards, hasFilters, type DueFilter, type Filters } from '@/lib/filters'
import { cardPlacement, moveCardPreview, type CardPlacement } from '@/lib/kanban-order'
import { categories, type BoardDetail, type Card, type Column } from '@/lib/types'
import { messageOf } from '@/lib/api'
import { ErrorAlert } from './feedback'
import { CardContent } from './card-content'

export type Mutate = (path: string, method: string, input?: Record<string, unknown>) => Promise<void>
const defaultFilters: Filters = { search: '', label: '', due: 'all', archived: false }
const kanbanKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { active, droppableContainers, droppableRects } = args.context
  const rects = new Map([...droppableRects].filter(([id]) => {
    const target = droppableContainers.get(id)?.data.current
    return active?.data.current?.type === 'column' ? target?.type === 'column' : target?.type === 'card' || target?.cardCount === 0
  }))
  return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableRects: rects } })
}
type Editor = { kind: 'new-card'; columnId: string } | { kind: 'card'; card: Card } | { kind: 'new-column' } | { kind: 'rename-column'; column: Column } | { kind: 'delete-column'; column: Column } | null
function SortableCard({ card, disabled, busy, onOpen }: { card: Card; disabled: boolean; busy: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: `card:${card.id}`, disabled, data: { type: 'card', card, columnId: card.column_id } })
  return <article ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`kanban-card ${isDragging ? 'dragging card-placeholder' : ''}`} data-testid={`card-${card.id}`}>
    {!disabled && <button ref={setActivatorNodeRef} className="card-grip" {...attributes} {...listeners} aria-label={`Déplacer ${card.title}`}><GripVertical size={14} /></button>}
    <button className="card-open" onClick={onOpen} disabled={busy} aria-label={`Ouvrir ${card.title}`}>
      <CardContent card={card} />
    </button>
  </article>
}
function SortableColumn({ column, index, total, cards, disabled, readOnly, busy, onOpenCard, onAddCard, onEdit, onDelete, onReorder }: { column: Column; index: number; total: number; cards: Card[]; disabled: boolean; readOnly: boolean; busy: boolean; onOpenCard: (card: Card) => void; onAddCard: () => void; onEdit: () => void; onDelete: () => void; onReorder: (delta: number) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `column:${column.id}`, disabled, data: { type: 'column', columnId: column.id, cardCount: cards.length } })
  return <section ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`kanban-column ${isDragging ? 'dragging' : ''}`} aria-label={`Colonne ${column.title}`} data-testid={`column-${column.id}`}>
    <div className="column-heading"><span className={`column-dot dot-${index % 4}`} />{!disabled && <button className="column-grip" {...attributes} {...listeners} aria-label={`Réordonner ${column.title}`}><GripVertical size={15} /></button>}<h2>{column.title}</h2><span className="column-count">{cards.length}</span>
      {!readOnly && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Options de ${column.title}`} disabled={busy}><MoreHorizontal size={18} /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={onEdit}><Settings2 size={15} />Renommer la colonne</DropdownMenuItem><DropdownMenuItem disabled={index === 0} onSelect={() => onReorder(-1)}><ArrowLeftToLine size={15} />Déplacer à gauche</DropdownMenuItem><DropdownMenuItem disabled={index === total - 1} onSelect={() => onReorder(1)}><ArrowRightToLine size={15} />Déplacer à droite</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem disabled={column.cards.length > 0} onSelect={onDelete} className="danger-text"><Trash2 size={15} />Supprimer la colonne vide</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}
    </div>
    <SortableContext items={cards.map(card => `card:${card.id}`)} strategy={verticalListSortingStrategy}>
      <div className="column-cards">{cards.map(card => <SortableCard key={card.id} card={card} disabled={disabled} busy={busy} onOpen={() => onOpenCard(card)} />)}{!cards.length && <div className="column-empty">{column.cards.length ? 'Aucune carte correspondante' : 'Un peu de place pour vos idées.'}</div>}</div>
    </SortableContext>
    {!readOnly && <Button variant="ghost" className="add-card" disabled={busy} onClick={onAddCard}><Plus size={16} />Ajouter une carte</Button>}
  </section>
}
export function Kanban({ board, busy, onBack, onEditBoard, onArchiveBoard, mutate }: { board: BoardDetail; busy: boolean; onBack: () => void; onEditBoard: () => void; onArchiveBoard: () => void; mutate: Mutate }) {
  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [editor, setEditor] = useState<Editor>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Column[] | null>(null)
  const previewRef = useRef<Column[] | null>(null)
  const [dragged, setDragged] = useState<{ card: Card; width: number; height: number } | null>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const dropPlacement = useRef<CardPlacement | null>(null)
  const columnsNode = useRef<HTMLDivElement>(null)
  function showPreview(columns: Column[] | null) { previewRef.current = columns; setPreview(columns) }
  const columns = preview ?? board.columns
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }), useSensor(KeyboardSensor, { coordinateGetter: kanbanKeyboardCoordinates }))
  const filtered = hasFilters(filters)
  const disabled = busy || board.archived || filtered
  const allCards = board.columns.flatMap(column => column.cards)
  const labels = [...new Set(allCards.flatMap(card => card.labels))].sort((a, b) => a.localeCompare(b, 'fr'))
  const visibleCount = board.columns.reduce((total, column) => total + filterCards(column.cards, filters).length, 0)
  const archivedCount = allCards.filter(card => card.archived).length
  async function perform(action: () => Promise<void>) { setError(''); try { await action() } catch (error) { setError(messageOf(error)) } }
  async function reorder(column: Column, delta: number) {
    const from = board.columns.findIndex(item => item.id === column.id)
    await perform(() => mutate('/columns/order', 'PUT', { column_ids: arrayMove(board.columns, from, from + delta).map(item => item.id) }))
  }
  const collisions: CollisionDetection = args => {
    pointer.current = args.pointerCoordinates
    dropPlacement.current = null
    if (args.active.data.current?.type === 'column') {
      return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter(item => item.data.current?.type === 'column') })
    }
    if (!args.pointerCoordinates) return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter(item => item.data.current?.type === 'card' || item.data.current?.cardCount === 0) })
    const bounds = columnsNode.current?.getBoundingClientRect()
    const point = args.pointerCoordinates
    if (!bounds || point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) return []
    const hit = pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter(item => item.data.current?.type === 'column') })[0]
    const current = previewRef.current ?? board.columns
    const column = current.find(column => column.id === hit?.data?.droppableContainer.data.current?.columnId)
    if (!column) return []
    const cards = column.cards.filter(card => !card.archived)
    const remaining = cards.filter(card => `card:${card.id}` !== args.active.id)
    const nodes = new Map(args.droppableContainers.map(item => [item.id, item.node.current]))
    const next = remaining.findIndex(card => {
      const rect = nodes.get(`card:${card.id}`)?.getBoundingClientRect()
      return rect && point.y < rect.top + rect.height / 2
    })
    const position = next < 0 ? remaining.length : next
    dropPlacement.current = { columnId: column.id, position }
    // Sortable expects an index in the current list; the API expects one after removal.
    const target = cards.some(card => `card:${card.id}` === args.active.id) ? cards[position] : remaining[position]
    return [{ id: target ? `card:${target.id}` : `column:${column.id}` }]
  }
  function dragStart({ active, activatorEvent }: DragStartEvent) {
    setError('')
    pointer.current = null; dropPlacement.current = null
    const card = active.data.current?.card as Card | undefined
    // The active rect is populated after onDragStart; measure the untouched source now.
    const rect = active.rect.current.initial ?? (activatorEvent.target instanceof Element ? activatorEvent.target.closest('.kanban-card')?.getBoundingClientRect() : null)
    if (card && rect) {
      showPreview(board.columns)
      setDragged({ card, width: rect.width, height: rect.height })
    }
  }
  function crossColumnPlacement({ active, over }: DragOverEvent): CardPlacement | null {
    if (!over || active.id === over.id) return null
    const current = previewRef.current ?? board.columns
    const cardId = active.data.current?.card?.id as string | undefined
    const source = cardId ? cardPlacement(current, cardId) : null
    const target = current.find(column => column.id === over.data.current?.columnId)
    if (!source || !target || source.columnId === target.id) return null
    const cards = target.cards.filter(card => !card.archived)
    const overIndex = cards.findIndex(card => `card:${card.id}` === over.id)
    const below = (pointer.current?.y ?? active.rect.current.translated?.top ?? 0) > over.rect.top + over.rect.height / 2
    return { columnId: target.id, position: overIndex < 0 ? cards.length : overIndex + (below ? 1 : 0) }
  }
  function dragOver(event: DragOverEvent) {
    if (disabled || event.active.data.current?.type !== 'card') return
    const current = previewRef.current ?? board.columns
    const source = cardPlacement(current, event.active.data.current.card.id)
    const placement = pointer.current ? dropPlacement.current : crossColumnPlacement(event)
    if (placement && placement.columnId !== source?.columnId) showPreview(moveCardPreview(current, event.active.data.current.card.id, placement))
  }
  function cancelDrag() { setDragged(null); showPreview(null) }
  async function dragEnd(event: DragEndEvent) {
    const { active, over } = event
    setDragged(null)
    if (!over || disabled) { showPreview(null); return }
    const source = active.data.current
    const target = over.data.current
    if (!source || !target) { showPreview(null); return }
    if (source.type === 'column') {
      const from = board.columns.findIndex(column => column.id === source.columnId)
      const to = board.columns.findIndex(column => column.id === target.columnId)
      if (from >= 0 && to >= 0 && from !== to) await perform(() => mutate('/columns/order', 'PUT', { column_ids: arrayMove(board.columns, from, to).map(column => column.id) }))
    } else {
      const card: Card = source.card
      const current = previewRef.current ?? board.columns
      const column = current.find(column => column.id === target.columnId)
      const placement = cardPlacement(current, card.id)
      if (!column || !placement) { showPreview(null); return }
      const cards = column.cards.filter(item => !item.archived)
      const final = pointer.current ? dropPlacement.current : crossColumnPlacement(event) ?? (active.id === over.id ? placement : {
        columnId: column.id,
        position: target.type === 'card' ? cards.findIndex(item => item.id === target.card.id) : cards.filter(item => item.id !== card.id).length,
      })
      if (!final) { showPreview(null); return }
      const original = cardPlacement(board.columns, card.id)
      if (original?.columnId === final.columnId && original.position === final.position) { showPreview(null); return }
      showPreview(moveCardPreview(current, card.id, final))
      try { await perform(() => mutate(`/cards/${card.id}/move`, 'POST', { column_id: final.columnId, position: final.position })) }
      finally { showPreview(null) }
    }
  }
  return <div className="board-page">
    <div className="breadcrumbs"><button onClick={onBack}><ArrowLeft size={15} />Mes projets</button><span>/</span><span>{categories[board.category].label}</span></div>
    <header className="page-heading board-heading"><div><div className="eyebrow"><span style={{ background: categories[board.category].color }} />{categories[board.category].label}{board.archived && <Badge variant="secondary">Projet archivé</Badge>}</div><h1>{board.title}</h1>{board.description && <p className="board-description">{board.description}</p>}</div><div className="heading-actions"><Button variant="outline" onClick={onEditBoard} disabled={busy}><Settings2 size={16} />Modifier</Button><Button variant="outline" onClick={onArchiveBoard} disabled={busy}><Archive size={16} />{board.archived ? 'Restaurer le projet' : 'Archiver le projet'}</Button></div></header>
    {board.archived && <div className="notice"><Archive size={17} />Ce projet est archivé et consultable. Restaurez-le pour reprendre le travail.</div>}
    <div className="board-toolbar"><div className="search-box"><Search size={17} aria-hidden="true" /><Input aria-label="Rechercher dans les cartes" placeholder="Rechercher une carte…" value={filters.search} onChange={event => setFilters({ ...filters, search: event.target.value })} /></div><div className="filter-controls"><ListFilter size={16} aria-hidden="true" /><select aria-label="Filtrer par étiquette" value={filters.label} onChange={event => setFilters({ ...filters, label: event.target.value })}><option value="">Toutes les étiquettes</option>{labels.map(label => <option key={label}>{label}</option>)}</select><select aria-label="Filtrer par échéance" value={filters.due} onChange={event => setFilters({ ...filters, due: event.target.value as DueFilter })}><option value="all">Toutes les échéances</option><option value="overdue">En retard</option><option value="today">Aujourd’hui</option><option value="soon">7 prochains jours</option><option value="none">Sans échéance</option></select><Button variant={filters.archived ? 'secondary' : 'ghost'} size="sm" aria-pressed={filters.archived} onClick={() => setFilters({ ...filters, archived: !filters.archived })}><Archive size={15} />Archives <span className="archive-count">{archivedCount}</span></Button></div></div>
    <div className="board-status"><span>{visibleCount} carte{visibleCount !== 1 ? 's' : ''}{filters.archived ? ' archivée' + (visibleCount !== 1 ? 's' : '') : ''}</span>{filtered ? <><span className="filter-hint">Filtres actifs · déplacement disponible dans le détail d’une carte</span><button onClick={() => setFilters(defaultFilters)}><X size={13} />Effacer les filtres</button></> : <span>Vos idées avancent, une carte à la fois.</span>}</div>
    {error && <ErrorAlert message={error} />}
    <DndContext sensors={sensors} collisionDetection={collisions} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} onDragStart={dragStart} onDragOver={dragOver} onDragCancel={cancelDrag} onDragEnd={dragEnd} accessibility={{ screenReaderInstructions: { draggable: 'Pour déplacer, appuyez sur Espace, puis utilisez les flèches. Appuyez sur Espace pour déposer ou Échap pour annuler. Vous pouvez aussi utiliser les menus des colonnes et le détail des cartes.' } }}>
      <SortableContext items={board.columns.map(column => `column:${column.id}`)} strategy={horizontalListSortingStrategy}>
        <div ref={columnsNode} className="kanban-columns">{columns.map((column, index) => <SortableColumn key={column.id} column={column} index={index} total={columns.length} cards={filterCards(column.cards, filters)} disabled={disabled} readOnly={board.archived} busy={busy} onOpenCard={card => setEditor({ kind: 'card', card })} onAddCard={() => setEditor({ kind: 'new-card', columnId: column.id })} onEdit={() => setEditor({ kind: 'rename-column', column })} onDelete={() => setEditor({ kind: 'delete-column', column })} onReorder={delta => reorder(column, delta)} />)}{!board.archived && <Button variant="ghost" className="add-column" onClick={() => setEditor({ kind: 'new-column' })} disabled={busy}><Plus size={17} />Ajouter une colonne</Button>}</div>
      </SortableContext>
      {createPortal(<DragOverlay adjustScale={false} dropAnimation={null}>
        {dragged && <article className="kanban-card card-drag-overlay" data-testid="card-drag-overlay" style={{ width: dragged.width, height: dragged.height }} aria-hidden="true"><div className="card-grip"><GripVertical size={14} /></div><div className="card-open"><CardContent card={dragged.card} /></div></article>}
      </DragOverlay>, document.body)}
    </DndContext>
    {editor?.kind === 'new-column' && <TextEditor title="Nouvelle colonne" label="Nom de la colonne" maxLength={80} submitLabel="Créer la colonne" onSave={title => mutate('/columns', 'POST', { title })} onClose={() => setEditor(null)} />}
    {editor?.kind === 'rename-column' && <TextEditor title="Renommer la colonne" label="Nom de la colonne" value={editor.column.title} maxLength={80} onSave={title => mutate(`/columns/${editor.column.id}`, 'PATCH', { title })} onClose={() => setEditor(null)} />}
    {editor?.kind === 'delete-column' && <ConfirmDialog title="Supprimer cette colonne ?" description={`La colonne « ${editor.column.title} » sera supprimée. Cette action est définitive et ne concerne que cette colonne vide.`} confirmLabel="Supprimer la colonne" destructive onConfirm={() => mutate(`/columns/${editor.column.id}`, 'DELETE')} onClose={() => setEditor(null)} />}
    {(editor?.kind === 'new-card' || editor?.kind === 'card') && <CardEditor initial={editor.kind === 'card' ? editor.card : null} columns={board.columns} initialColumnId={editor.kind === 'card' ? editor.card.column_id : editor.columnId} readOnly={board.archived} onSave={(value, columnId) => editor.kind === 'card' ? mutate(`/cards/${editor.card.id}`, 'PATCH', value) : mutate('/cards', 'POST', { ...value, column_id: columnId })} onArchive={() => editor.kind === 'card' ? mutate(`/cards/${editor.card.id}`, 'PATCH', { archived: !editor.card.archived }) : Promise.resolve()} onMove={columnId => editor.kind === 'card' ? mutate(`/cards/${editor.card.id}/move`, 'POST', { column_id: columnId, position: board.columns.find(column => column.id === columnId)!.cards.filter(card => !card.archived && card.id !== editor.card.id).length }) : Promise.resolve()} onClose={() => setEditor(null)} />}
  </div>
}
