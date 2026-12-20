import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BoardEditor } from './forms'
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
