import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './lib/api'
import type { BoardDetail } from './lib/types'
vi.mock('./lib/api', async importOriginal => ({ ...await importOriginal<typeof import('./lib/api')>(), api: vi.fn() }))
const idA = '00000000-0000-4000-8000-000000000001'
const idB = '00000000-0000-4000-8000-000000000002'
function fixture(id: string, title: string): BoardDetail {
  return { id, title, description: '', category: 'personal', archived: false, revision: 1, card_count: 0, columns: [], created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z' }
}
const boardA = fixture(idA, 'Projet fictif A')
const boardB = fixture(idB, 'Projet fictif B')
afterEach(() => { window.history.replaceState(null, '', '/'); vi.resetAllMocks() })
describe('navigation pendant une mutation', () => {
  it('ne laisse pas une lecture ancienne remplacer la mutation reçue pendant le rechargement', async () => {
    let finishMutation!: (value: BoardDetail) => void
    let finishRead!: (value: BoardDetail) => void
    const mutation = new Promise<BoardDetail>(resolve => { finishMutation = resolve })
    const read = new Promise<BoardDetail>(resolve => { finishRead = resolve })
    let reads = 0
    vi.mocked(api).mockImplementation((path, method = 'GET') => {
      if (path.startsWith('/boards?')) return Promise.resolve([boardA, boardB]) as never
      if (path === `/boards/${idA}`) return (method !== 'GET' ? mutation : ++reads === 1 ? Promise.resolve(boardA) : read) as never
      if (path === `/boards/${idB}`) return Promise.resolve(boardB) as never
      throw new Error(`Requête imprévue : ${path}`)
    })
    window.history.replaceState(null, '', `/?board=${idA}`)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: boardA.title })
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le projet' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/boards/${idA}`, 'PATCH', expect.anything()))
    act(() => { window.history.pushState(null, '', `/?board=${idB}`); window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByRole('heading', { name: boardB.title })
    act(() => { window.history.pushState(null, '', `/?board=${idA}`); window.dispatchEvent(new PopStateEvent('popstate')) })
    await waitFor(() => expect(reads).toBe(2))
    await act(async () => { finishMutation({ ...boardA, title: 'Mutation synthétique récente', revision: 2 }); await mutation })
    await act(async () => { finishRead(boardA); await read })
    expect(screen.getByRole('heading', { name: 'Mutation synthétique récente' })).toBeVisible()
  })
  it('conserve la révision récente après réouverture du même tableau puis réception de l’ancienne réponse', async () => {
    let complete!: (value: BoardDetail) => void
    const pending = new Promise<BoardDetail>(resolve => { complete = resolve })
    let latest = boardA
    vi.mocked(api).mockImplementation((path, method = 'GET') => {
      if (path.startsWith('/boards?')) return Promise.resolve([boardA, boardB]) as never
      if (path === `/boards/${idA}`) return (method === 'GET' ? Promise.resolve(latest) : pending) as never
      if (path === `/boards/${idB}`) return Promise.resolve(boardB) as never
      throw new Error(`Requête imprévue : ${path}`)
    })
    window.history.replaceState(null, '', `/?board=${idA}`)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: boardA.title })
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le projet' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/boards/${idA}`, 'PATCH', expect.anything()))
    act(() => { window.history.pushState(null, '', `/?board=${idB}`); window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByRole('heading', { name: boardB.title })
    latest = { ...boardA, title: 'Version synthétique récente', revision: 3 }
    act(() => { window.history.pushState(null, '', `/?board=${idA}`); window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByRole('heading', { name: latest.title })
    await act(async () => { complete({ ...boardA, title: 'Ancienne version synthétique', revision: 2 }); await pending })
    expect(screen.getByRole('heading', { name: latest.title })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Mes projets' }))
    expect(screen.getByRole('button', { name: `Ouvrir le projet ${latest.title}` })).toBeVisible()
  })
  it('ferme l’éditeur au popstate et ignore la réponse tardive de l’ancien projet', async () => {
    let completeA!: (value: BoardDetail) => void
    const pendingA = new Promise<BoardDetail>(resolve => { completeA = resolve })
    vi.mocked(api).mockImplementation((path, method = 'GET') => {
      if (path.startsWith('/boards?')) return Promise.resolve([boardA, boardB]) as never
      if (path === `/boards/${idA}`) return (method === 'GET' ? Promise.resolve(boardA) : pendingA) as never
      if (path === `/boards/${idB}`) return Promise.resolve(boardB) as never
      throw new Error(`Requête imprévue : ${path}`)
    })
    window.history.replaceState(null, '', `/?board=${idA}`)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: boardA.title })
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le projet' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/boards/${idA}`, 'PATCH', expect.anything()))
    act(() => { window.history.pushState(null, '', `/?board=${idB}`); window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByRole('heading', { name: boardB.title })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(async () => { completeA({ ...boardA, title: 'Projet A modifié', revision: 2 }); await pendingA })
    expect(screen.getByRole('heading', { name: boardB.title })).toBeVisible()
    expect(window.location.search).toBe(`?board=${idB}`)
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    expect(screen.getByLabelText('Nom du projet')).toHaveValue(boardB.title)
    await user.click(screen.getByRole('button', { name: 'Enregistrer le projet' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/boards/${idB}`, 'PATCH', expect.objectContaining({ title: boardB.title, expected_revision: 1 })))
  })
})
