import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from './api'
afterEach(() => vi.unstubAllGlobals())
describe('transport API', () => {
  it('ne transmet que des requêtes same origin et expose les erreurs réseau', async () => {
    const request = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', request)
    await expect(api('/boards')).rejects.toThrow('Votre saisie est conservée')
    expect(request).toHaveBeenCalledWith('/api/boards', expect.objectContaining({ method: 'GET' }))
  })
  it('distingue conflit de révision et contrainte métier', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Révision périmée. Le tableau a été modifié.' }), { status: 409 })).mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Restaurez le tableau avant de modifier son contenu.' }), { status: 409 })))
    await expect(api('/boards/a', 'PATCH', {})).rejects.toThrow('autre onglet')
    await expect(api('/boards/a', 'PATCH', {})).rejects.toThrow('Restaurez le tableau')
  })
  it('convertit une erreur proxy HTML en message utilisable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 })))
    await expect(api('/boards')).rejects.toMatchObject({ status: 502, message: expect.stringContaining('serveur') })
    expect(new ApiError(409, 'conflit')).toBeInstanceOf(Error)
  })
})
