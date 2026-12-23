import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BoardEditor, CardEditor } from './forms'
import type { Card, Column } from '@/lib/types'
describe('formulaire de projet', () => {
  it('conserve tous les champs après une erreur de sauvegarde', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockRejectedValue(new Error('Serveur indisponible'))
    const onClose = vi.fn()
    render(<BoardEditor initial={null} category="school" onSave={onSave} onClose={onClose} />)
    await user.type(screen.getByLabelText('Nom du projet'), 'Projet fictif')
    await user.type(screen.getByLabelText('Description'), 'Description à conserver')
    await user.click(screen.getByRole('button', { name: 'Créer le projet' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Serveur indisponible')
    expect(screen.getByLabelText('Nom du projet')).toHaveValue('Projet fictif')
    expect(screen.getByLabelText('Description')).toHaveValue('Description à conserver')
    expect(onClose).not.toHaveBeenCalled()
  })
  it('refuse un titre uniquement composé d’espaces', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    render(<BoardEditor initial={null} category="personal" onSave={onSave} onClose={vi.fn()} />)
    await user.type(screen.getByLabelText('Nom du projet'), '   ')
    await user.click(screen.getByRole('button', { name: 'Créer le projet' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nom')
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('ordre des étapes de checklist', () => {
  it('affiche les indices depuis zéro et les recalcule sans perdre les étapes après suppression', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(undefined)
    const checklist = ['Premier exemple', 'Deuxième exemple', 'Troisième exemple'].map((text, index) => ({
      id: `00000000-0000-4000-8000-00000000000${index}`, text, completed: index === 2,
    }))
    const card: Card = { id: 'card', column_id: 'column', title: 'Carte fictive', description: '', due_date: null, labels: [], checklist, archived: false, position: 0, created_at: '', updated_at: '' }
    const columns: Column[] = [{ id: 'column', board_id: 'board', title: 'Colonne', position: 0, cards: [card] }]
    render(<CardEditor initial={card} columns={columns} initialColumnId="column" readOnly={false} onSave={onSave} onClose={vi.fn()} onArchive={vi.fn()} onMove={vi.fn()} />)
    expect(screen.getAllByTestId('checklist-index').map(element => element.textContent)).toEqual(['0', '1', '2'])
    await user.click(screen.getByRole('button', { name: 'Supprimer l’étape 1' }))
    expect(screen.getAllByTestId('checklist-index').map(element => element.textContent)).toEqual(['0', '1'])
    expect(screen.getByLabelText('Étape 1', { exact: true })).toHaveValue('Troisième exemple')
    expect(screen.getByRole('checkbox', { name: 'Terminer l’étape 1' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Enregistrer la carte' }))
    expect(onSave.mock.calls[0][0].checklist).toEqual([checklist[0], checklist[2]])
  })
})
