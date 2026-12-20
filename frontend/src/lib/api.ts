export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, { method, signal, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'Connexion impossible. Vérifiez votre connexion puis réessayez. Votre saisie est conservée.')
  }
  if (!response.ok) {
    let detail = ''
    try {
      const json = await response.json()
      if (typeof json.detail === 'string') detail = json.detail
    } catch { /* The proxy may return an HTML error page. */ }
    if (response.status === 409) {
      const message = detail.startsWith('Révision périmée.')
        ? 'Ce projet a été modifié dans un autre onglet. Les données ont été rechargées. Votre saisie est conservée : vérifiez-la avant de réessayer.'
        : `${detail || 'Le projet ne permet plus cette opération.'} Les données ont été rechargées. Votre saisie est conservée.`
      throw new ApiError(409, message)
    }
    const message = response.status === 404 ? 'Ce projet ou cet élément est introuvable. Revenez à vos projets pour actualiser la liste.' : response.status === 422 ? 'Certaines informations sont invalides. Vérifiez les champs et leurs limites.' : response.status >= 500 ? 'Le serveur est momentanément indisponible. Réessayez dans quelques instants.' : detail || 'L’opération a échoué. Vérifiez vos données et réessayez.'
    throw new ApiError(response.status, message)
  }
  return response.json() as Promise<T>
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'
