import { useState } from 'react'
import { createPortal } from 'react-dom'
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import type { ChecklistItem } from '@/lib/types'

function ChecklistRow({ item, index, disabled, onUpdate, onRemove }: {
  item: ChecklistItem; index: number; disabled: boolean;
  onUpdate: (item: ChecklistItem) => void; onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled })
  return <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`checklist-item ${isDragging ? 'dragging' : ''}`} data-testid={`checklist-item-${item.id}`}>
    <button ref={setActivatorNodeRef} type="button" className="checklist-grip" {...attributes} {...listeners} aria-label={`Réordonner l’étape ${index}`} disabled={disabled}><GripVertical size={15} /></button>
    <span className="checklist-index" data-testid="checklist-index" aria-hidden="true">{index}</span>
    <input type="checkbox" aria-label={`Terminer l’étape ${index}`} checked={item.completed} onChange={event => onUpdate({ ...item, completed: event.target.checked })} disabled={disabled} />
    <Input aria-label={`Étape ${index}`} value={item.text} maxLength={300} onChange={event => onUpdate({ ...item, text: event.target.value })} className={item.completed ? 'completed-item' : ''} disabled={disabled} />
    <Button type="button" size="icon" variant="ghost" aria-label={`Supprimer l’étape ${index}`} onClick={onRemove} disabled={disabled}><Trash2 size={15} /></Button>
  </div>
}

export function ChecklistEditor({ items, disabled, onChange, onDragStateChange }: {
  items: ChecklistItem[]; disabled: boolean; onChange: (items: ChecklistItem[]) => void; onDragStateChange: (dragging: boolean) => void;
}) {
  const [active, setActive] = useState<{ item: ChecklistItem; width: number; height: number } | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  function finish() { setActive(null); onDragStateChange(false) }
  function dragEnd({ active, over }: DragEndEvent) {
    finish()
    if (disabled || !over || active.id === over.id) return
    const from = items.findIndex(item => item.id === active.id)
    const to = items.findIndex(item => item.id === over.id)
    if (from >= 0 && to >= 0) onChange(arrayMove(items, from, to))
  }
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={({ active, activatorEvent }) => {
    const item = items.find(item => item.id === active.id)
    const rect = active.rect.current.initial ?? (activatorEvent.target instanceof Element ? activatorEvent.target.closest('.checklist-item')?.getBoundingClientRect() : null)
    if (item && rect) { setActive({ item, width: rect.width, height: rect.height }); onDragStateChange(true) }
  }} onDragEnd={dragEnd} onDragCancel={finish} accessibility={{ screenReaderInstructions: { draggable: 'Pour réordonner une étape, appuyez sur Espace, puis utilisez les flèches. Appuyez sur Espace pour déposer ou Échap pour annuler. Les indices commencent à zéro.' } }}>
    <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
      <div className="checklist-items">{items.map((item, index) => <ChecklistRow key={item.id} item={item} index={index} disabled={disabled} onUpdate={updated => onChange(items.map(item => item.id === updated.id ? updated : item))} onRemove={() => onChange(items.filter(candidate => candidate.id !== item.id))} />)}</div>
    </SortableContext>
    {createPortal(<DragOverlay adjustScale={false} dropAnimation={null} zIndex={100}>
      {active && <div className="checklist-item checklist-drag-overlay" style={{ width: active.width, height: active.height }} aria-hidden="true"><GripVertical size={15} /><span className="checklist-index">{items.findIndex(item => item.id === active.item.id)}</span><input type="checkbox" checked={active.item.completed} readOnly tabIndex={-1} /><span className={`checklist-drag-text ${active.item.completed ? 'completed-item' : ''}`}>{active.item.text}</span></div>}
    </DragOverlay>, document.body)}
  </DndContext>
}
