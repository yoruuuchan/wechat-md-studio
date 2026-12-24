import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { ArrowLeft, ChevronDown, Copy, Ellipsis, History, Pencil, Search, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useDocumentHistory } from '@/hooks/useDocumentHistory'
import { useI18n } from '@/hooks/useI18n'
import { copyArticle, deleteVersions } from '@/lib/doc-history'
import { DOC_FAVORITES_KEY, articleMatches, articleStats, readDocFavorites } from '@/lib/doc-library'
import { toggleId } from '@/lib/favorites'
import type { DocRecord } from '@/lib/store'
import { DocVersions } from './DocVersions'

export interface LibraryProps {
  docs: DocRecord[]
  activeId: string
  setDocs: Dispatch<SetStateAction<DocRecord[]>>
  trashDocs: DocRecord[]
  trashError?: boolean
  onRestoreDoc: (id: string) => Promise<boolean>
  onPurgeDoc: (id: string) => Promise<boolean>
  onSelectDoc: (id: string) => void
  onCreateDoc: () => void
  onCreateSample: () => void
  onDeleteDoc: (id: string) => void
}

export function DocLibrary(p: LibraryProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  useDocumentHistory(p.docs.find(doc => doc.id === p.activeId))
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button data-library-trigger title={t('topbar.switchDoc')} aria-label={t('library.title')}
          className="ya-tool !h-8 shrink-0 focus-visible:outline-brand">
          <ChevronDown size={14} aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent data-library className="ya-pop flex max-h-[min(620px,calc(92dvh/var(--ui-zoom,1)))] flex-col gap-3 overflow-hidden p-4 sm:max-w-xl sm:p-6"
        aria-describedby={undefined} onOpenAutoFocus={e => {
          if (window.matchMedia('(pointer: coarse)').matches) {
            e.preventDefault()
            if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
          }
        }}>
        <LibraryContent {...p} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

type View = 'all' | 'favorites' | 'trash'

function LibraryContent(p: LibraryProps & { close: () => void }) {
  const { t, lang } = useI18n()
  const [view, setView] = useState<View>('all')
  const [query, setQuery] = useState('')
  const [stars, setStars] = useState(readDocFavorites)
  const [historyId, setHistoryId] = useState<string>()
  const [rename, setRename] = useState<DocRecord>()
  const [purge, setPurge] = useState<DocRecord>()
  const [busy, setBusy] = useState(false)
  const history = p.docs.find(doc => doc.id === historyId)
  const trash = view === 'trash'
  const time = useMemo(() => new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB',
    { dateStyle: 'short', timeStyle: 'short', hour12: false }), [lang])
  const rows = useMemo(() => {
    const source = trash ? p.trashDocs : p.docs
    return source.filter(doc => (view !== 'favorites' || stars.includes(doc.id)) && articleMatches(doc, query))
      .sort((a, b) => (b.deletedAt ?? b.updatedAt) - (a.deletedAt ?? a.updatedAt))
  }, [trash, p.trashDocs, p.docs, view, stars, query])

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === DOC_FAVORITES_KEY || event.key === null) setStars(readDocFavorites())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function updateStars(next: string[]) {
    setStars(next)
    try {
      localStorage.setItem(DOC_FAVORITES_KEY, JSON.stringify(next))
    } catch {
      toast.error(t('library.favoriteError'))
    }
  }
  function openCopy(copy: DocRecord) {
    p.setDocs(current => [copy, ...current])
    p.onSelectDoc(copy.id)
    p.close()
  }
  async function restoreDoc(doc: DocRecord) {
    setBusy(true)
    try {
      if (!await p.onRestoreDoc(doc.id)) {
        toast.error(t('drafts.restoreFailed'))
        return
      }
      toast.success(t('editor.toast.restored'))
      p.close()
    } finally {
      setBusy(false)
    }
  }
  async function purgeDoc(doc: DocRecord) {
    setBusy(true)
    try {
      if (!await p.onPurgeDoc(doc.id)) {
        toast.error(t('drafts.purgeFailed'))
        return
      }
      // A deleted cloud row can coexist with a live local working copy.
      if (!p.docs.some(other => other.id === doc.id)) {
        const favorites = readDocFavorites()
        if (favorites.includes(doc.id)) updateStars(favorites.filter(id => id !== doc.id))
        await deleteVersions(doc.id).catch(() => toast.error(t('history.purgeError')))
      }
      setPurge(undefined)
    } finally {
      setBusy(false)
    }
  }

  if (history) return (
    <>
      <div className="flex shrink-0 items-center gap-2 pr-6">
        <button className="ya-tool !size-8" aria-label={t('library.back')} onClick={() => setHistoryId(undefined)}><ArrowLeft size={18} /></button>
        <DialogTitle className="shrink-0">{t('history.title')}</DialogTitle>
        <span className="truncate text-[13px] text-ink-3">{history.name}</span>
      </div>
      <DocVersions key={history.id} doc={history} onCopy={openCopy} />
    </>
  )

  return (
    <>
      <DialogTitle className="shrink-0 pr-8">{t('library.title')}</DialogTitle>
      <div className="relative shrink-0">
        <Search size={16} className="pointer-events-none absolute left-3 top-2.5 text-ink-3" aria-hidden />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t('drafts.search')} aria-label={t('drafts.search')} className="ya-input w-full !pl-9" />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {(['all', 'favorites', 'trash'] as const).map(key => (
          <button key={key} data-library-tab={key} aria-pressed={view === key} data-active={view === key}
            className="ya-tool !h-8 !px-2 !text-[13px]" onClick={() => { setView(key); setQuery('') }}>
            {t(key === 'trash' ? 'drafts.bin' : key === 'all' ? 'library.all' : 'library.favorites')}
          </button>
        ))}
        <span className="ml-auto text-[12px] tabular-nums text-ink-3" role="status">{t('drafts.count', { n: rows.length })}</span>
      </div>
      {trash && p.trashError && <p className="text-[12px] text-bad-700" role="alert">{t('library.binError')}</p>}
      <ul className="ya-well min-h-0 divide-y divide-line-2 overflow-y-auto overscroll-contain p-1.5" key={view}>
        {!rows.length && <li className="py-10 text-center text-[13px] text-ink-3">
          {t(query.trim() || view === 'all' ? 'drafts.emptyFiltered' : trash ? 'library.emptyBin' : 'library.emptyStars')}
        </li>}
        {rows.map(doc => {
          const active = doc.id === p.activeId && !trash
          const favorite = stars.includes(doc.id)
          const starLabel = t(favorite ? 'library.unstar' : 'library.star')
          const title = doc.name || t('common.unnamedDoc')
          const readable = doc.contentLoaded !== false
          const details = (
            <>
              <span className="block truncate text-[14px] font-semibold text-ink-1">{title}</span>
              <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] leading-5 tabular-nums text-ink-3">
                <span>{t(trash ? 'drafts.deletedAt' : 'library.edited', { time: time.format(doc.deletedAt ?? doc.updatedAt) })}</span>
                {readable ? <ArticleCounts content={doc.content} /> : <span>{t('library.unloaded')}</span>}
              </span>
            </>
          )
          return (
            <li data-library-row={doc.id} key={doc.id} className="py-1">
              <div className={`flex items-center gap-0.5 rounded-xl pl-2.5 pr-1 sm:gap-1 ${active ? 'ya-selected' : ''}`}>
                {trash ? <>
                  <div className="min-w-0 flex-1 py-2">{details}</div>
                  <button data-library-restore disabled={busy} className="ya-btn ya-btn-secondary ya-btn-sm shrink-0" onClick={() => void restoreDoc(doc)}>
                    {t('drafts.restore')}
                  </button>
                  <button data-library-purge disabled={busy} className="ya-tool !size-9 shrink-0 hover:!text-bad-700"
                    title={t('drafts.purge')} aria-label={t('drafts.purge')} onClick={() => setPurge(doc)}>
                    <Trash2 size={16} />
                  </button>
                </> : <>
                  <button data-library-open={doc.id} aria-current={active || undefined} title={title} className="min-w-0 flex-1 py-2 text-left"
                    onClick={() => { p.onSelectDoc(doc.id); p.close() }}>
                    {details}
                  </button>
                  <button className={`ya-tool !size-9 shrink-0 ${favorite ? '!text-brand' : ''}`} aria-pressed={favorite}
                    title={starLabel} aria-label={starLabel} onClick={() => updateStars(toggleId(stars, doc.id))}>
                    <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button data-library-history title={t('history.title')} aria-label={t('history.title')} className="ya-tool !size-9 shrink-0"
                    onClick={() => setHistoryId(doc.id)}><History size={17} /></button>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger className="ya-tool !size-9 shrink-0" data-library-actions
                      aria-label={t('library.actions')} title={t('library.actions')}><Ellipsis size={18} /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="ya-pop min-w-40 border-none">
                      <DropdownMenuItem className="h-10 rounded-lg" disabled={!readable} onSelect={() => setRename(doc)}>
                        <Pencil />{t('library.rename')}
                      </DropdownMenuItem>
                      <DropdownMenuItem data-library-duplicate className="h-10 rounded-lg" disabled={!readable}
                        onSelect={() => openCopy(copyArticle(doc))}><Copy />{t('library.duplicate')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem data-library-delete className="h-10 rounded-lg text-bad-700" disabled={!readable}
                        onSelect={() => { p.close(); p.onDeleteDoc(doc.id) }}>
                        <Trash2 />{t('common.delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex shrink-0 flex-wrap justify-end gap-3">
        <button data-library-sample className="ya-btn ya-btn-secondary" onClick={() => { p.onCreateSample(); p.close() }}>{t('topbar.newSample')}</button>
        <button data-library-new className="ya-btn ya-btn-primary" onClick={() => { p.onCreateDoc(); p.close() }}>{t('topbar.newDoc')}</button>
      </div>
      <Dialog open={!!rename} onOpenChange={v => { if (!v) setRename(undefined) }}>
        <DialogContent className="ya-pop sm:max-w-sm" aria-describedby={undefined}>
          <DialogTitle>{t('library.rename')}</DialogTitle>
          {rename && <form className="flex flex-col gap-4" onSubmit={event => {
            event.preventDefault()
            const name = String(new FormData(event.currentTarget).get('name')).trim()
            if (!name) return
            const id = rename.id
            p.setDocs(docs => docs.map(doc => doc.id !== id || doc.contentLoaded === false
              ? doc : { ...doc, name, autoName: false, updatedAt: Date.now() }))
            setRename(undefined)
          }}>
            <input name="name" required maxLength={200} pattern=".*\S.*" aria-label={t('topbar.docNameTitle')} className="ya-input min-w-0"
              defaultValue={rename.name} onFocus={e => e.target.select()} />
            <div className="flex justify-end gap-3">
              <button type="button" className="ya-btn ya-btn-secondary" onClick={() => setRename(undefined)}>{t('common.cancel')}</button>
              <button className="ya-btn ya-btn-primary">{t('library.rename')}</button>
            </div>
          </form>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!purge} onOpenChange={v => { if (!v && !busy) setPurge(undefined) }}>
        <DialogContent className="ya-pop sm:max-w-sm" aria-describedby={undefined}>
          <DialogTitle>{t('drafts.purge')}</DialogTitle>
          {purge && <>
            <p className="break-words text-[13px]">{t(p.docs.some(doc => doc.id === purge.id) ? 'drafts.purgeConfirm' : 'library.purge', { name: purge.name || t('common.unnamedDoc') })}</p>
            <div className="flex justify-end gap-3">
              <button disabled={busy} className="ya-btn ya-btn-secondary" onClick={() => setPurge(undefined)}>{t('common.cancel')}</button>
              <button disabled={busy} className="ya-btn ya-btn-danger" onClick={() => void purgeDoc(purge)}>{t('drafts.purge')}</button>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </>
  )
}

function ArticleCounts({ content }: { content: string }) {
  const { t } = useI18n()
  const { chars, images } = useMemo(() => articleStats(content), [content])
  return <span>{t('drafts.chars', { n: chars })} · {t('drafts.images', { n: images })}</span>
}
