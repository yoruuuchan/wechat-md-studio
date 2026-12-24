import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { editionsSchema, applyWholeEdition, type Edition, type Editions, type EditionMode, type EditionEdit } from '@contracts/edition'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n } from '@/hooks/useI18n'
import { editEditionRow, editionImages, inspectEdition, replaceEdition, type EditionRow } from '@/lib/edition'
import { resolveImgSrc } from '@/lib/image'
import { isReedLocal } from '@/lib/reed-assets'
import { watchReedPreview } from '@/lib/reed-preview'
import { copyAiText } from './AiWritingDialog'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  source: string
  mode: EditionMode
  value?: Editions
  onChange: (value: Editions | undefined) => boolean | void
  /** Zero-based line in the rendered platform edition. */
  line?: number
  onConnectAi?: () => void
}

type Details = ReturnType<typeof inspectEdition>
const secondary = 'ya-btn ya-btn-secondary ya-btn-sm max-sm:min-h-11'
const input = 'ya-input w-full !h-auto resize-y !py-3 !text-[13px] leading-relaxed'
const snippet = (text: string) => text.replace(/\s+/g, ' ').slice(0, 80)

function selectionAt(details: Details, line?: number) {
  if (line !== undefined) {
    if (line === details.titleLine) return 'title'
    if (details.endingLine !== undefined && line >= details.endingLine) return 'ending'
    const row = details.rows.find(row => row.start !== undefined && row.end !== undefined && line >= row.start && line < row.end)
    if (row) return String(row.line)
  }
  const first = details.rows.find(row => row !== details.titleRow)
  return first ? String(first.line) : 'title'
}

function CoverChoices({ source, cover, onPick }: {
  source: string; cover?: string; onPick: (src?: string) => void
}) {
  const { t } = useI18n()
  const images = useMemo(() => editionImages(source), [source])
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (root.current) return watchReedPreview(root.current)
  }, [images])
  if (!images.length) return <p className="text-ink-3">{t('editionDialog.coverEmpty')}</p>
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" ref={root}>
      {images.map(({ src, alt }, index) => {
        const label = alt || t('editionDialog.coverImage', { n: index + 1 })
        return (
          <button key={src} type="button" data-edition-cover={index} aria-pressed={cover === src}
            onClick={() => onPick(cover === src ? undefined : src)}
            className={`min-w-0 rounded-xl p-1.5 text-left ${cover === src ? 'ya-selected' : ''}`}>
            <img className="aspect-[4/3] w-full rounded-lg object-cover" alt="" referrerPolicy="no-referrer"
              {...(isReedLocal(src) ? { 'data-reed-local': src } : { src: resolveImgSrc(src) })} />
            <span className="mt-1 block truncate text-xs" title={label}>{label}</span>
          </button>
        )
      })}
    </div>
  )
}

function ConflictRow({ edit, rows, onResolve }: {
  edit: EditionEdit; rows: EditionRow[]; onResolve: (action: 'remove' | 'append' | EditionRow) => void
}) {
  const { t } = useI18n()
  const [line, setLine] = useState('')
  const target = rows.find(row => String(row.line) === line && !row.edit)
  return (
    <section className="space-y-2 py-3" data-edition-conflict>
      <p className="font-medium text-ink-1">{t('editionDialog.old')}</p>
      <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words font-sans">{edit.original}</pre>
      {edit.replacement !== undefined && <>
        <p className="font-medium text-ink-1">{t('editionDialog.mine')}</p>
        <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words font-sans">{edit.replacement}</pre>
      </>}
      {edit.hidden && <p>{t('editionDialog.hidden')}</p>}
      {edit.breakBefore && <p>{t('editionDialog.break')}</p>}
      <select className="ya-input w-full max-sm:min-h-11" aria-label={t('editionDialog.choose')}
        value={line} onChange={event => setLine(event.target.value)} data-edition-destination>
        <option value="">{t('editionDialog.choose')}</option>
        {rows.map(row => <option key={row.line} value={row.line} disabled={Boolean(row.edit)}>
          {row.line + 1} · {snippet(row.anchor.original)}
        </option>)}
      </select>
      <div className="flex flex-wrap gap-2">
        <button className={secondary} data-edition-attach disabled={!target}
          onClick={() => target && onResolve(target)}>{t('editionDialog.attach')}</button>
        {edit.replacement?.trim() && !edit.hidden &&
          <button className={secondary} data-edition-append onClick={() => onResolve('append')}>{t('editionDialog.keepEnding')}</button>}
        <button className="ya-link-btn danger max-sm:min-h-11" data-edition-discard onClick={() => onResolve('remove')}>
          {t('editionDialog.discard')}
        </button>
      </div>
    </section>
  )
}

/** Keep an explicit draft until Apply. A source update never moves the open
 * textarea to a new paragraph, and changes on another platform survive Apply.
 */
function EditionEditor({ source, mode, value, line, onChange, onOpenChange, onConnectAi }: Props) {
  const { t } = useI18n()
  const platform = t(`topbar.mode.${mode}`)
  const [base, setBase] = useState(source)
  const [initial] = useState(value?.[mode])
  const [draft, setDraft] = useState<Edition>(initial ?? {})
  const details = useMemo(() => inspectEdition(base, mode, draft), [base, mode, draft])
  const { projection, titleRow, originalTitle, conflicts, wholeChanged, titleChanged, coverChanged } = details
  const rows = details.rows.filter(row => row !== titleRow)
  const [selection, setSelection] = useState(() => selectionAt(details, line))
  const [page, setPage] = useState(projection.stale ? 'review' : 'blocks')
  const [rewrite, setRewrite] = useState('')
  const activeRow = rows.find(row => String(row.line) === selection)
  const activeText = activeRow?.edit?.replacement ?? activeRow?.anchor.original ?? ''
  const rowHasImage = editionImages(activeText).length > 0
  const selectedButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selectedButton.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selection, page])
  const issues = conflicts.length + Number(wholeChanged) + Number(titleChanged) + Number(coverChanged)
  const currentPage = page === 'review' && !issues ? 'blocks' : page
  const ai = currentPage === 'ai'
  const prompt = ai ? t('editionDialog.prompt', { platform, approach: t(`editionDialog.${mode}`), source: base }) : ''
  const next = replaceEdition(value, mode, draft)
  const changed = JSON.stringify(replaceEdition(undefined, mode, initial ?? {})) !==
    JSON.stringify(replaceEdition(undefined, mode, draft))
  const external = JSON.stringify(initial) !== JSON.stringify(value?.[mode])
  const outdated = source !== base || external
  const dirty = changed || Boolean(rewrite.trim())
  const patch = (change: Partial<Edition>) => setDraft({ ...draft, ...change })
  const clearTitle = () => patch({ title: undefined, titleOriginal: undefined })
  const reset = () => {
    setDraft({})
    setPage('blocks')
    setSelection('title')
    setRewrite('')
  }
  const resolve = (edit: EditionEdit, action: 'remove' | 'append' | EditionRow) => {
    const remaining = { ...draft, edits: draft.edits?.filter(item => item !== edit) }
    if (action === 'append') remaining.ending = [draft.ending, edit.replacement].filter(Boolean).join('\n\n')
    setDraft(typeof action === 'string' ? remaining : editEditionRow(remaining, action, edit))
    if (action !== 'remove') setSelection(action === 'append' ? 'ending' : String(action.line))
  }
  const apply = () => {
    if (outdated || (ai ? !rewrite.trim() : projection.stale)) return
    const updated = ai ? applyWholeEdition(base, mode, value, rewrite) : next
    if (updated && !editionsSchema.safeParse(updated).success) {
      toast.error(t('editionDialog.invalid'))
      return
    }
    if (onChange(updated) !== false) onOpenChange(false)
  }

  const choices = [
    { id: 'title', label: t('editionDialog.intro'), status: '' },
    ...rows.map(row => ({
      id: String(row.line),
      label: snippet(row.edit?.replacement || row.anchor.original),
      status: !row.edit ? '' : t(row.edit.hidden ? 'editionDialog.hidden' :
        row.edit.replacement !== undefined ? 'editionDialog.edited' : 'editionDialog.break'),
    })),
    { id: 'ending', label: t('editionDialog.ending'), status: draft.ending?.trim() ? t('editionDialog.edited') : '' },
  ]

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent data-edition-dialog={mode}
        onInteractOutside={event => { if (dirty) event.preventDefault() }}
        className="!flex h-[min(90dvh,620px)] min-w-0 flex-col gap-3 overflow-hidden !bg-surface-base p-4 sm:max-w-3xl sm:gap-4 sm:p-6">
        <DialogHeader className="shrink-0 pr-6 text-left">
          <DialogTitle>{t('editionDialog.title', { platform })}</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed text-ink-2">
            {t(draft.whole ? 'editionDialog.independent' : 'editionDialog.follows')}
          </DialogDescription>
        </DialogHeader>
        {outdated && <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-warn-700">
          {t(external ? 'editionDialog.external' : 'editionDialog.newer')}
          {!external && <button className={secondary} onClick={() => {
            setBase(source)
            setSelection('title')
            setPage('review')
          }}>{t('editionDialog.reload')}</button>}
        </div>}
        <Tabs value={currentPage} onValueChange={setPage} className="min-h-0 min-w-0 flex-1 gap-3">
          <TabsList className="h-11 w-full shrink-0 rounded-xl bg-surface-sunken sm:h-9 sm:w-fit" style={{ boxShadow: 'var(--shadow-inset)' }}>
            <TabsTrigger className="min-w-0 px-2 text-xs sm:px-4" value="blocks" data-edition-tab="blocks">{t('editionDialog.blocks')}</TabsTrigger>
            <TabsTrigger className="min-w-0 px-2 text-xs sm:px-4" value="ai" data-edition-tab="ai">{t('editionDialog.ai')}</TabsTrigger>
            {issues > 0 && <TabsTrigger className="min-w-0 px-2 text-xs !text-warn-700 sm:px-4" value="review" data-edition-tab="review">
              {t('editionDialog.review', { n: issues })}
            </TabsTrigger>}
          </TabsList>
          <TabsContent value="blocks" className="min-h-0 min-w-0">
            <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:grid-rows-1 sm:gap-5">
              <select data-edition-select aria-label={t('editionDialog.select')} value={selection}
                onChange={event => setSelection(event.target.value)} className="ya-input min-h-11 w-full min-w-0 sm:hidden">
                {choices.map(choice => <option key={choice.id} value={choice.id}>
                  {choice.status && `${choice.status} · `}{choice.label}
                </option>)}
              </select>
              <nav className="ya-well hidden min-h-0 overflow-auto overscroll-contain p-1.5 sm:block" aria-label={t('editionDialog.select')}>
                {choices.map(choice => <button key={choice.id} data-edition-item={choice.id}
                  ref={choice.id === selection ? selectedButton : undefined} aria-pressed={choice.id === selection}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px] ${choice.id === selection ? 'ya-selected' : 'text-ink-2'}`}
                  onClick={() => setSelection(choice.id)}>
                  <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                  {choice.status && <span className="shrink-0 text-xs text-ink-3">{choice.status}</span>}
                </button>)}
              </nav>
              <div key={selection} className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain p-1 text-[13px] text-ink-2">
                {selection === 'title' && <>
                  <label className="block space-y-2">
                    <span className="font-medium text-ink-1">{t('editionDialog.heading')}</span>
                    <input data-edition-title className="ya-input w-full max-sm:min-h-11" maxLength={2000}
                      placeholder={originalTitle || t('editionDialog.headingEmpty')} value={draft.title ?? originalTitle}
                      onChange={event => patch({ title: event.target.value === originalTitle ? undefined : event.target.value, titleOriginal: originalTitle })} />
                  </label>
                  {draft.title !== undefined && <button className="ya-link-btn" onClick={clearTitle}>{t('editionDialog.useTitle')}</button>}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink-1">{t('editionDialog.cover')}</span>
                    {draft.cover && <button className="ya-link-btn" data-edition-cover-reset onClick={() => patch({ cover: undefined })}>
                      {t('editionDialog.coverAuto')}
                    </button>}
                  </div>
                  {mode === 'wechat' && <p className="text-xs text-ink-3">{t('editionDialog.coverWechat')}</p>}
                  {mode !== 'wechat' && !details.titleRow && !draft.title?.trim() && <p className="text-xs text-ink-3">{t('editionDialog.coverTitle')}</p>}
                  <CoverChoices source={projection.source} cover={draft.cover} onPick={cover => patch({ cover })} />
                </>}
                {selection === 'ending' && <label className="block space-y-2">
                  <span className="font-medium text-ink-1">{t('editionDialog.ending')}</span>
                  <textarea data-edition-ending rows={8} className={input} value={draft.ending ?? ''}
                    placeholder={t('editionDialog.endingEmpty')} onChange={event => patch({ ending: event.target.value })} />
                </label>}
                {activeRow && <>
                  <div className="flex min-h-8 items-center justify-between gap-2">
                    <span className="font-medium tabular-nums text-ink-1">
                      {t(draft.whole ? 'editionDialog.independentLine' : 'editionDialog.section', { n: activeRow.line + 1 })}
                    </span>
                    {activeRow.edit && <button className="ya-link-btn" data-edition-restore onClick={() =>
                      patch({ edits: draft.edits?.filter(edit => edit !== activeRow.edit) })}>{t('editionDialog.restore')}</button>}
                  </div>
                  <textarea data-edition-text aria-label={t('editionDialog.text')} rows={7} className={input}
                    value={activeText} disabled={activeRow.edit?.hidden}
                    onChange={event => setDraft(editEditionRow(draft, activeRow, { replacement: event.target.value }))} />
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    <label className="flex min-h-9 items-center gap-2 max-sm:min-h-11">
                      <input type="checkbox" data-edition-hide checked={Boolean(activeRow.edit?.hidden)}
                        onChange={event => setDraft(editEditionRow(draft, activeRow, { hidden: event.target.checked }))} />
                      {t('editionDialog.hide')}
                    </label>
                    {mode === 'cards' && <label className="flex min-h-9 items-center gap-2 max-sm:min-h-11">
                      <input type="checkbox" data-edition-break checked={Boolean(activeRow.edit?.breakBefore)}
                        disabled={activeRow.edit?.hidden || (activeRow === rows[0] && !titleRow && !draft.title)}
                        onChange={event => setDraft(editEditionRow(draft, activeRow, { breakBefore: event.target.checked }))} />
                      {t('editionDialog.split')}
                    </label>}
                  </div>
                  {rowHasImage && !activeRow.edit?.hidden && <div className="space-y-1" data-edition-block-cover>
                    <span className="font-medium text-ink-1">{t('editionDialog.cover')}</span>
                    {mode === 'wechat' && <p className="text-xs text-ink-3">{t('editionDialog.coverWechat')}</p>}
                    <CoverChoices source={activeText} cover={draft.cover} onPick={cover => patch({ cover })} />
                  </div>}
                  {activeRow.edit?.replacement !== undefined && <details>
                    <summary className="cursor-pointer text-xs">{t('editionDialog.original')}</summary>
                    <pre className="mt-2 whitespace-pre-wrap break-words font-sans">{activeRow.anchor.original}</pre>
                  </details>}
                </>}
              </div>
            </div>
          </TabsContent>
          <TabsContent value="review" className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1 text-[13px] leading-relaxed text-ink-2">
            {wholeChanged && draft.whole && <section className="space-y-2" data-edition-whole-change>
              <p>{t('editionDialog.sourceChange')}</p>
              <details>
                <summary className="cursor-pointer">{t('editionDialog.newSource')}</summary>
                <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-sans">{base}</pre>
              </details>
              <button className={secondary} data-edition-keep-whole onClick={() =>
                patch({ whole: { source: draft.whole!.source, base } })}>{t('editionDialog.keepWhole')}</button>
            </section>}
            {titleChanged && <section className="space-y-2">
              <p>{t('editionDialog.titleConflict')} · {originalTitle || t('editionDialog.noTitle')}</p>
              <p className="break-words font-medium">{draft.title}</p>
              <div className="flex flex-wrap gap-2">
                <button className={secondary} onClick={() => patch({ titleOriginal: originalTitle })}>{t('editionDialog.keepTitle')}</button>
                <button className={secondary} onClick={clearTitle}>{t('editionDialog.useTitle')}</button>
              </div>
            </section>}
            {coverChanged && <section className="space-y-2">
              <p>{t('editionDialog.coverConflict')}</p>
              <div className="flex flex-wrap gap-2">
                <button className={secondary} onClick={() => { setSelection('title'); setPage('blocks') }}>{t('editionDialog.chooseCover')}</button>
                <button className={secondary} onClick={() => patch({ cover: undefined })}>{t('editionDialog.coverAuto')}</button>
              </div>
            </section>}
            {!!conflicts.length && <>
              <p className="text-warn-700">{t('editionDialog.conflict')}</p>
              <div className="divide-y divide-line-2" key={conflicts.length}>
                {conflicts.map((edit, index) => <ConflictRow key={index} edit={edit} rows={rows} onResolve={action => resolve(edit, action)} />)}
              </div>
            </>}
          </TabsContent>
          <TabsContent value="ai" className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-1 text-[13px] leading-relaxed text-ink-2">
            <p>{t('editionDialog.promptNotice')}</p>
            <details>
              <summary className="cursor-pointer text-xs">{t('editionDialog.showPrompt')}</summary>
              <textarea readOnly data-edition-prompt aria-label={t('editionDialog.showPrompt')} value={prompt} rows={5} className={`${input} mt-2`} />
            </details>
            <div className="flex flex-wrap items-center gap-2">
              <button className={secondary} data-edition-copy disabled={outdated || !base.trim()}
                onClick={() => void copyAiText(prompt, t('ai.label.prompt'))}>{t('editionDialog.copyPrompt')}</button>
              {onConnectAi && <button className={secondary} data-edition-connect disabled={dirty || outdated || projection.stale} onClick={onConnectAi}>
                {t('editionDialog.connect')}
              </button>}
            </div>
            {projection.stale && onConnectAi && <p className="text-xs text-warn-700">{t('versionTools.reviewFirst', { name: platform })}</p>}
            {dirty && onConnectAi && <p className="text-xs text-ink-3">{t('editionDialog.saveFirst')}</p>}
            <label className="block space-y-2">
              <span className="font-medium text-ink-1">{t('editionDialog.rewrite')}</span>
              <textarea rows={6} className={input} data-edition-rewrite value={rewrite} onChange={event => setRewrite(event.target.value)} />
            </label>
            <p className="text-xs text-ink-3">{t('editionDialog.replace')}</p>
          </TabsContent>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {projection.changed && <button className="ya-link-btn mr-auto max-sm:min-h-11" data-edition-reset onClick={reset}>
            {t('editionDialog.reset')}
          </button>}
          <button className="ya-btn ya-btn-secondary max-sm:min-h-11" data-edition-cancel onClick={() => onOpenChange(false)}>{t('common.cancel')}</button>
          <button className="ya-btn ya-btn-primary max-sm:min-h-11" data-edition-apply
            disabled={outdated || (ai ? !rewrite.trim() : projection.stale || !changed)} onClick={apply}>
            {t(ai ? 'editionDialog.applyWhole' : 'editionDialog.apply')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function EditionDialog(props: Props) {
  return props.open ? <EditionEditor key={props.mode} {...props} /> : null
}
