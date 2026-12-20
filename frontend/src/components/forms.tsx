import { useState, type FormEvent, type ReactNode } from 'react'
import { Archive, CalendarDays, Check, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Textarea } from './ui/textarea'
import { ErrorAlert } from './feedback'
import { messageOf } from '@/lib/api'
import { categories, type BoardSummary, type BoardInput, type Category, type Card, type CardInput, type Column } from '@/lib/types'

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="field"><Label htmlFor={id}>{label}</Label>{children}</div>
}
export function EditorDialog({ title, description, onClose, busy, children }: { title: string; description: string; onClose: () => void; busy: boolean; children: ReactNode }) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent className="editor-dialog" onInteractOutside={event => { if (busy) event.preventDefault() }} onEscapeKeyDown={event => { if (busy) event.preventDefault() }}><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>
}
export function BoardEditor({ initial, category, onSave, onClose }: { initial: BoardSummary | null; category: Category; onSave: (value: BoardInput) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [selectedCategory, setCategory] = useState<Category>(initial?.category ?? category)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) { setError('Donnez un nom à votre projet.'); return }
    setBusy(true); setError('')
    try { await onSave({ title: title.trim(), description, category: selectedCategory }); onClose() } catch (error) { setError(messageOf(error)) } finally { setBusy(false) }
  }
  return <EditorDialog title={initial ? 'Modifier le projet' : 'Un nouveau départ'} description={initial ? 'Ajustez les informations de votre projet.' : 'Un projet, un tableau. Donnez forme à votre prochaine idée.'} onClose={onClose} busy={busy}>
    <form onSubmit={submit} className="editor-form">
      <Field id="board-title" label="Nom du projet"><Input id="board-title" value={title} onChange={event => setTitle(event.target.value)} placeholder="Ex. Projet de fin d’études" maxLength={120} required autoFocus disabled={busy} /></Field>
      <Field id="board-category" label="Catégorie"><select id="board-category" value={selectedCategory} onChange={event => setCategory(event.target.value as Category)} disabled={busy}>{Object.entries(categories).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select></Field>
      <Field id="board-description" label="Description"><Textarea id="board-description" value={description} onChange={event => setDescription(event.target.value)} placeholder="Quel est l’objectif de ce projet ?" maxLength={5000} rows={4} disabled={busy} /></Field>
      {error && <ErrorAlert message={error} />}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Annuler</Button><Button disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer le projet' : 'Créer le projet'}</Button></DialogFooter>
    </form>
  </EditorDialog>
}
export function TextEditor({ title, value = '', label, maxLength, submitLabel = 'Enregistrer', onSave, onClose }: { title: string; value?: string; label: string; maxLength: number; submitLabel?: string; onSave: (text: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(value)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!text.trim()) { setError('Le nom ne peut pas être vide.'); return }
    setBusy(true); setError('')
    try { await onSave(text.trim()); onClose() } catch (error) { setError(messageOf(error)) } finally { setBusy(false) }
  }
  return <EditorDialog title={title} description="Organisez votre tableau à votre façon." onClose={onClose} busy={busy}><form className="editor-form" onSubmit={submit}><Field id="column-name" label={label}><Input id="column-name" value={text} onChange={event => setText(event.target.value)} maxLength={maxLength} required autoFocus disabled={busy} /></Field>{error && <ErrorAlert message={error} />}<DialogFooter><Button variant="outline" type="button" onClick={onClose} disabled={busy}>Annuler</Button><Button disabled={busy}>{busy ? 'Enregistrement…' : submitLabel}</Button></DialogFooter></form></EditorDialog>
}
export function ConfirmDialog({ title, description, confirmLabel, onConfirm, onClose, destructive = false }: { title: string; description: string; confirmLabel: string; onConfirm: () => Promise<void>; onClose: () => void; destructive?: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function confirm() { setBusy(true); setError(''); try { await onConfirm(); onClose() } catch (error) { setError(messageOf(error)) } finally { setBusy(false) } }
  return <EditorDialog title={title} description={description} onClose={onClose} busy={busy}>{error && <ErrorAlert message={error} />}<DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Annuler</Button><Button variant={destructive ? 'destructive' : 'default'} onClick={confirm} disabled={busy}>{busy ? 'En cours…' : confirmLabel}</Button></DialogFooter></EditorDialog>
}
function checklistId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16)); bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
export function CardEditor({ initial, columns, initialColumnId, readOnly, onSave, onArchive, onMove, onClose }: {
  initial: Card | null; columns: Column[]; initialColumnId: string; readOnly: boolean;
  onSave: (value: CardInput, columnId: string) => Promise<void>; onArchive: () => Promise<void>;
  onMove: (columnId: string) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState<CardInput>({ title: initial?.title ?? '', description: initial?.description ?? '', due_date: initial?.due_date ?? null, labels: initial?.labels ?? [], checklist: initial?.checklist.map(item => ({ ...item })) ?? [] })
  const [labelText, setLabelText] = useState(initial?.labels.join(', ') ?? '')
  const [columnId, setColumnId] = useState(initialColumnId)
  const [itemText, setItemText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const disabled = busy || readOnly || !!initial?.archived
  const completed = draft.checklist.filter(item => item.completed).length
  const dirty = initial && (draft.title !== initial.title || draft.description !== initial.description || draft.due_date !== initial.due_date || labelText !== initial.labels.join(', ') || JSON.stringify(draft.checklist) !== JSON.stringify(initial.checklist))
  async function execute(action: () => Promise<void>, close = true) {
    setBusy(true); setError('')
    try { await action(); if (close) onClose() } catch (error) { setError(messageOf(error)) } finally { setBusy(false) }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!draft.title.trim()) { setError('Donnez un titre à votre carte.'); return }
    const labels = [...new Set(labelText.split(',').map(label => label.trim()).filter(Boolean))]
    if (labels.length > 10 || labels.some(label => label.length > 32)) { setError('Utilisez au maximum 10 étiquettes de 32 caractères chacune.'); return }
    if (draft.checklist.some(item => !item.text.trim())) { setError('Chaque étape de la checklist doit avoir un texte.'); return }
    const checklist = draft.checklist.map(item => ({ ...item, text: item.text.trim() }))
    if (itemText.trim() && checklist.length < 100) checklist.push({ id: checklistId(), text: itemText.trim(), completed: false })
    await execute(() => onSave({ ...draft, title: draft.title.trim(), labels, checklist }, columnId))
  }
  function addItem() {
    if (!itemText.trim() || draft.checklist.length >= 100) return
    setDraft({ ...draft, checklist: [...draft.checklist, { id: checklistId(), text: itemText.trim(), completed: false }] }); setItemText('')
  }
  return <EditorDialog title={initial ? 'Détail de la carte' : 'Nouvelle carte'} description={initial?.archived ? 'Cette carte est archivée. Restaurez-la pour la modifier.' : readOnly ? 'Restaurez le projet pour modifier ses cartes.' : 'Les petits pas font avancer les grands projets.'} onClose={onClose} busy={busy}>
    <form className="editor-form card-editor" onSubmit={submit}>
      <Field id="card-title" label="Titre de la carte"><Input id="card-title" value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} maxLength={200} required autoFocus disabled={disabled} /></Field>
      <Field id="card-description" label="Description"><Textarea id="card-description" value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} placeholder="Ajoutez du contexte, des idées, des liens…" rows={4} maxLength={20000} disabled={disabled} /></Field>
      <div className="field-row"><Field id="card-due" label="Échéance"><div className="input-icon"><CalendarDays size={16} aria-hidden="true" /><Input id="card-due" type="date" value={draft.due_date ?? ''} onChange={event => setDraft({ ...draft, due_date: event.target.value || null })} disabled={disabled} /></div></Field>
      <Field id="card-column" label={initial ? 'Déplacer vers' : 'Colonne'}><select id="card-column" value={columnId} onChange={event => setColumnId(event.target.value)} disabled={disabled}>{columns.map(column => <option key={column.id} value={column.id}>{column.title}</option>)}</select></Field></div>
      {initial && columnId !== initialColumnId && !disabled && <div className="move-panel"><p>La carte sera placée à la fin de la colonne. {dirty ? 'Enregistrez d’abord vos modifications ou rouvrez la carte avant de la déplacer.' : ''}</p><Button type="button" size="sm" variant="outline" disabled={!!dirty} onClick={() => execute(() => onMove(columnId))}>Déplacer la carte</Button></div>}
      <Field id="card-labels" label="Étiquettes"><Input id="card-labels" value={labelText} onChange={event => setLabelText(event.target.value)} placeholder="Ex. Important, Design, À relire" maxLength={340} disabled={disabled} /><small>Séparez les étiquettes par des virgules · 10 maximum</small></Field>
      <div className="checklist-heading"><Label>Checklist</Label><span>{completed}/{draft.checklist.length}</span></div>
      {draft.checklist.length > 0 && <div className="progress-track"><div style={{ width: `${completed / draft.checklist.length * 100}%` }} /></div>}
      <div className="checklist-items">{draft.checklist.map((item, index) => <div className="checklist-item" key={item.id}><input type="checkbox" aria-label={`Terminer l’étape ${index + 1}`} checked={item.completed} onChange={event => setDraft({ ...draft, checklist: draft.checklist.map(i => i.id === item.id ? { ...i, completed: event.target.checked } : i) })} disabled={disabled} /><Input aria-label={`Étape ${index + 1}`} value={item.text} maxLength={300} onChange={event => setDraft({ ...draft, checklist: draft.checklist.map(i => i.id === item.id ? { ...i, text: event.target.value } : i) })} className={item.completed ? 'completed-item' : ''} disabled={disabled} /><Button type="button" size="icon" variant="ghost" aria-label={`Supprimer l’étape ${index + 1}`} onClick={() => setDraft({ ...draft, checklist: draft.checklist.filter(i => i.id !== item.id) })} disabled={disabled}><Trash2 size={15} /></Button></div>)}</div>
      {!disabled && draft.checklist.length < 100 && <div className="checklist-item"><Input aria-label="Nouvelle étape" placeholder="Ajouter une étape…" maxLength={300} value={itemText} onChange={event => setItemText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addItem() } }} /><Button type="button" size="icon" variant="outline" aria-label="Ajouter l’étape" disabled={!itemText.trim()} onClick={addItem}><Plus size={16} /></Button></div>}
      {error && <ErrorAlert message={error} />}
      <div className="card-editor-footer">{initial && !readOnly && <Button type="button" variant="ghost" onClick={() => execute(onArchive)} disabled={busy || !!dirty}>{initial.archived ? <RotateCcw size={16} /> : <Archive size={16} />}{initial.archived ? 'Restaurer la carte' : 'Archiver la carte'}</Button>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>{disabled ? 'Fermer' : 'Annuler'}</Button>{!readOnly && !initial?.archived && <Button disabled={busy || (!!initial && columnId !== initialColumnId)}><Check size={16} />{busy ? 'Enregistrement…' : initial ? 'Enregistrer la carte' : 'Créer la carte'}</Button>}</DialogFooter></div>
    </form>
  </EditorDialog>
}
