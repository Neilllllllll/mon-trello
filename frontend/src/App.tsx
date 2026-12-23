import { useCallback, useEffect, useRef, useState } from 'react'
import { Archive, ArrowUpRight, BriefcaseBusiness, Check, ChevronRight, FolderKanban, GraduationCap, Heart, LayoutGrid, Menu, Plus, Search, Sparkles, X } from 'lucide-react'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Badge } from './components/ui/badge'
import { BoardEditor, ConfirmDialog } from './components/forms'
import { ErrorAlert, Loading } from './components/feedback'
import { Kanban, type Mutate } from './components/kanban'
import { api, ApiError, messageOf } from './lib/api'
import { categories, type BoardSummary, type BoardDetail, type Category, type BoardInput } from './lib/types'

const categoryIcons = { school: GraduationCap, work: BriefcaseBusiness, personal: Heart }
function boardFromUrl() {
  const value = new URL(window.location.href).searchParams.get('board')
  return value && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) ? value : null
}
export default function App() {
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [archived, setArchived] = useState(false)
  const [selectedId, setSelected] = useState<string | null>(boardFromUrl)
  const selectedRef = useRef(selectedId)
  const [board, setBoard] = useState<BoardDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [boardLoading, setBoardLoading] = useState(false)
  const [error, setError] = useState('')
  const [boardError, setBoardError] = useState('')
  const [search, setSearch] = useState('')
  const [editor, setEditor] = useState<'new' | 'edit' | 'archive' | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const receive = useCallback((updated: BoardDetail) => {
    if (selectedRef.current === updated.id) setBoard(current => current?.id === updated.id && current.revision > updated.revision ? current : updated)
    setBoards(current => {
      if (current.some(item => item.id === updated.id && item.revision > updated.revision)) return current
      return updated.archived === archived ? [updated, ...current.filter(item => item.id !== updated.id)].sort((a, b) => b.updated_at.localeCompare(a.updated_at)) : current.filter(item => item.id !== updated.id)
    })
  }, [archived])
  function setSelectedId(id: string | null) {
    selectedRef.current = id
    setEditor(null)
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('board', id)
    else url.searchParams.delete('board')
    if (url.href !== window.location.href) window.history.pushState(null, '', url)
    setSelected(id)
  }
  useEffect(() => {
    const navigate = () => {
      const id = boardFromUrl()
      selectedRef.current = id
      setEditor(null)
      setSelected(id)
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    // Reset the request state before loading a different server collection.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true); setError('')
    api<BoardSummary[]>(`/boards?archived=${archived}`, 'GET', undefined, controller.signal).then(value => { if (!controller.signal.aborted) setBoards(value) }).catch(error => { if (!controller.signal.aborted) setError(messageOf(error)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [archived, reloadToken])
  useEffect(() => {
    // This state follows the requested board and is replaced by the fetch result.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!selectedId) { setBoard(null); return }
    const controller = new AbortController()
    setBoardLoading(true); setBoardError(''); setBoard(null)
    api<BoardDetail>(`/boards/${selectedId}`, 'GET', undefined, controller.signal).then(value => { if (!controller.signal.aborted && selectedRef.current === value.id) receive(value) }).catch(error => { if (!controller.signal.aborted) setBoardError(messageOf(error)) }).finally(() => { if (!controller.signal.aborted) setBoardLoading(false) })
    return () => controller.abort()
  }, [selectedId, receive])
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer) } }, [notice])
  const mutate: Mutate = async (path, method, input) => {
    if (!board || lock.current) throw new Error('Une opération est déjà en cours. Réessayez dans un instant.')
    lock.current = true; setBusy(true)
    try {
      const query = method === 'DELETE' ? `?expected_revision=${board.revision}` : ''
      const updated = await api<BoardDetail>(`/boards/${board.id}${path}${query}`, method, method === 'DELETE' ? undefined : { ...input, expected_revision: board.revision })
      receive(updated); setNotice('Modifications enregistrées')
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try { receive(await api<BoardDetail>(`/boards/${board.id}`)) } catch { throw new Error('Le projet a changé et son rechargement a échoué. Votre saisie est conservée. Vérifiez la connexion puis réessayez.') }
      }
      throw error
    } finally { lock.current = false; setBusy(false) }
  }
  async function saveBoard(value: BoardInput) {
    if (editor === 'edit') { await mutate('', 'PATCH', value); return }
    const created = await api<BoardDetail>('/boards', 'POST', value)
    setArchived(false); setSelectedId(created.id); setReloadToken(current => current + 1); setNotice('Votre projet est prêt')
  }
  function goCategory(value: Category | 'all', showArchives = false) { if (busy) return; setCategory(value); setArchived(showArchives); setSelectedId(null); setSearch(''); setSidebarOpen(false) }
  const visibleBoards = boards.filter(board => (category === 'all' || board.category === category) && `${board.title} ${board.description}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').includes(search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')))
  const activeCategory = board?.category ?? category
  return <div className="app-shell">
    {sidebarOpen && <button className="sidebar-backdrop" aria-label="Fermer la navigation" onClick={() => setSidebarOpen(false)} />}
    <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`} aria-label="Navigation principale">
      <a className="brand" href="#" onClick={event => { event.preventDefault(); goCategory('all') }}><span className="brand-mark"><FolderKanban size={22} strokeWidth={1.8} /></span><span>mon trello<span className="brand-dot">.</span></span></a>
      <div className="workspace-label">VOTRE ESPACE</div>
      <nav><button className={`nav-item ${!selectedId && category === 'all' && !archived ? 'active' : ''}`} onClick={() => goCategory('all')} disabled={busy}><LayoutGrid size={18} /><span>Tous les projets</span>{!archived && <span className="nav-count">{boards.length}</span>}</button>
      <div className="workspace-label category-label">CATÉGORIES</div>
      {(Object.keys(categories) as Category[]).map(key => { const Icon = categoryIcons[key]; return <button key={key} className={`nav-item ${activeCategory === key && !archived ? 'active' : ''}`} onClick={() => goCategory(key)} disabled={busy}><Icon size={18} style={{ color: categories[key].color }} /><span>{categories[key].label}</span>{!archived && <span className="nav-count">{boards.filter(board => board.category === key).length}</span>}</button> })}
      <div className="nav-separator" /><button className={`nav-item ${archived ? 'active' : ''}`} onClick={() => goCategory('all', true)} disabled={busy}><Archive size={18} /><span>Projets archivés</span></button></nav>
      <div className="sidebar-bottom"><div className="sidebar-note"><Sparkles size={20} /><strong>Une idée, puis un pas.</strong><p>Un espace pour faire avancer ce qui compte pour vous.</p></div><div className="workspace-footer"><span className="workspace-avatar">M</span><div><strong>Mon espace personnel</strong><span>Tout commence ici</span></div><span className="status-dot" /></div></div>
    </aside>
    <div className="app-main"><div className="topbar"><div><button className="mobile-menu" aria-label="Ouvrir la navigation" onClick={() => setSidebarOpen(true)}><Menu size={21} /></button><span className="topbar-home">Espace personnel</span><ChevronRight size={14} /><span>{selectedId ? 'Tableau' : archived ? 'Archives' : 'Projets'}</span></div><span className="topbar-tag"><span />Faites de la place à vos idées</span></div>
      <main>
      {selectedId ? <>{boardLoading ? <Loading label="Ouverture du tableau…" /> : boardError ? <div className="page-content"><ErrorAlert message={boardError} /><Button variant="outline" onClick={() => setSelectedId(null)}>Revenir aux projets</Button></div> : board && <Kanban key={board.id} board={board} busy={busy} onBack={() => setSelectedId(null)} onEditBoard={() => setEditor('edit')} onArchiveBoard={() => setEditor('archive')} mutate={mutate} />}</> : <div className="page-content projects-page">
        <header className="page-heading"><div><div className="eyebrow">VOTRE QUOTIDIEN, BIEN ORGANISÉ</div><h1>{archived ? 'Projets archivés' : category === 'all' ? 'Mes projets' : `Projets · ${categories[category].label}`}</h1><p>{archived ? 'Les projets en pause, à retrouver quand vous en avez besoin.' : 'Des idées aux résultats, gardez le cap sur vos projets.'}</p></div>{!archived && <Button onClick={() => setEditor('new')}><Plus size={17} />Nouveau projet</Button>}</header>
        {!archived && !loading && boards.length > 0 && <div className="overview-strip"><div><span className="overview-icon"><FolderKanban size={19} /></span><div><strong>{boards.length}</strong><span>projet{boards.length > 1 ? 's' : ''} en mouvement</span></div></div><div><span className="overview-icon purple"><Check size={19} /></span><div><strong>{boards.reduce((sum, board) => sum + board.card_count, 0)}</strong><span>carte{boards.reduce((sum, board) => sum + board.card_count, 0) > 1 ? 's' : ''} à explorer</span></div></div><p>Chaque petit pas compte.<br /><strong>À vous de jouer.</strong></p><span className="overview-art" aria-hidden="true">✳</span></div>}
        <div className="projects-toolbar"><div className="section-label">{archived ? 'Vos archives' : 'Vos tableaux'}<Badge variant="secondary">{visibleBoards.length}</Badge></div><div className="search-box"><Search size={17} aria-hidden="true" /><Input aria-label="Rechercher un projet" placeholder="Rechercher un projet…" value={search} onChange={event => setSearch(event.target.value)} />{search && <button aria-label="Effacer la recherche" onClick={() => setSearch('')}><X size={14} /></button>}</div></div>
        {loading ? <Loading /> : error ? <><ErrorAlert message={error} /><Button variant="outline" onClick={() => setReloadToken(current => current + 1)}>Réessayer</Button></> : visibleBoards.length ? <div className="project-grid">{visibleBoards.map(board => { const Icon = categoryIcons[board.category]; return <button key={board.id} className={`project-card category-${board.category}`} onClick={() => setSelectedId(board.id)} aria-label={`Ouvrir le projet ${board.title}`}><div className="project-card-top"><span className="project-icon"><Icon size={23} strokeWidth={1.7} /></span><span className="project-category">{categories[board.category].label}</span><ArrowUpRight size={18} className="project-arrow" /></div><h2>{board.title}</h2><p>{board.description || 'Un tableau prêt à accueillir vos prochaines idées.'}</p><div className="project-card-footer"><span><FolderKanban size={14} />{board.card_count} carte{board.card_count > 1 ? 's' : ''}</span><span>{board.archived ? 'Archivé' : 'Voir le tableau'}<ChevronRight size={14} /></span></div></button> })}{!archived && !search && <button className="new-project-card" onClick={() => setEditor('new')}><span><Plus size={25} /></span><strong>Un nouveau projet ?</strong><p>Il n’attend que vous.</p></button>}</div> : <div className="empty-state"><span className="empty-icon">{archived ? <Archive size={32} /> : search ? <Search size={32} /> : <FolderKanban size={32} />}</span><h2>{search ? 'Aucun projet trouvé' : archived ? 'Vos archives sont encore vides' : 'Faites une place à votre prochain projet'}</h2><p>{search ? 'Essayez un autre nom ou effacez votre recherche.' : archived ? 'Les projets archivés apparaîtront ici. Vous pourrez les restaurer à tout moment.' : 'Cours, travail ou envie personnelle : commencez par créer votre premier tableau.'}</p>{!archived && !search && <Button onClick={() => setEditor('new')}><Plus size={17} />Créer mon premier projet</Button>}</div>}
        <div className="page-footnote"><span />Un peu d’organisation, beaucoup de possibilités.</div>
      </div>}
      </main>
    </div>
    {notice && <div className="save-notice" role="status"><Check size={17} />{notice}</div>}
    {(editor === 'new' || editor === 'edit') && <BoardEditor initial={editor === 'edit' ? board : null} category={category === 'all' ? 'personal' : category} onSave={saveBoard} onClose={() => setEditor(null)} />}
    {editor === 'archive' && board && <ConfirmDialog title={board.archived ? 'Reprendre ce projet ?' : 'Archiver ce projet ?'} description={board.archived ? 'Votre projet et ses cartes seront de nouveau modifiables.' : 'Le projet et ses cartes resteront consultables dans vos archives. Vous pourrez le restaurer à tout moment.'} confirmLabel={board.archived ? 'Restaurer le projet' : 'Archiver le projet'} onConfirm={() => mutate('', 'PATCH', { archived: !board.archived })} onClose={() => setEditor(null)} />}
  </div>
}
