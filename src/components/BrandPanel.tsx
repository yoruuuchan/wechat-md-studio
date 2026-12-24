import { useState } from 'react'
import { Bookmark, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useI18n } from '@/hooks/useI18n'
import { readBrands, writeBrandEntry, type BrandLibrary } from '@/lib/brand-presets'
import { footerSchema, type Footer } from '@contracts/brand'
import type { ArticleLayout } from '@/lib/article-layout'
import type { MaterialItem } from '@/lib/render'

type Props = {
  layout: ArticleLayout
  showFooter: boolean
  disabled: boolean
  materials: MaterialItem[]
  onApply: (value: ArticleLayout) => void
  onFooter: (value: Footer | undefined) => void
  onUpload: (file: File) => Promise<void>
  onInsert: (text: string) => void
  selection: () => string
}

export function BrandPanel(p: Props) {
  const { t } = useI18n()
  const [library, setLibrary] = useState<BrandLibrary | null>(null)
  const [tab, setTab] = useState<'brands' | 'snippets'>('brands')
  const [name, setName] = useState('')
  const [snippet, setSnippet] = useState('')
  const [busy, setBusy] = useState(false)
  const footer = p.layout.footer ?? {}
  const open = (kind: typeof tab) => {
    try {
      setLibrary(readBrands())
      setTab(kind)
      setName('')
      setSnippet(kind === 'snippets' ? p.selection() : '')
    } catch { toast.error(t('brand.failed')) }
  }
  const change = (patch: Footer) => {
    const updated = footerSchema.safeParse({ ...footer, ...patch })
    if (!updated.success) return toast.error(t('brand.invalid'))
    p.onFooter(Object.values(updated.data).some(Boolean) ? updated.data : undefined)
  }
  const write = (key: string, value?: string | ArticleLayout) => {
    try {
      const existing = readBrands()[tab].find(entry => entry.name === key)
      if (value === undefined && !window.confirm(t('brand.confirmDelete', { name: key }))) return
      if (value !== undefined && existing && !window.confirm(t('brand.replace', { name: key }))) return
      setLibrary(writeBrandEntry(tab, key, value))
      setName('')
      setSnippet('')
      if (value !== undefined) toast.success(t('brand.saved'))
    } catch { toast.error(t('brand.failed')) }
  }
  const upload = async (file: File) => {
    setBusy(true)
    try {
      await p.onUpload(file)
    } catch { toast.error(t('brand.uploadFail')) }
    finally { setBusy(false) }
  }
  const choices = [...new Map(p.materials.filter(m => m.hasSrc && footerSchema.safeParse({ image: m.src }).success)
    .map(m => [m.src, m])).values()]
  const brand = tab === 'brands'
  return (
    <div className="mb-3 space-y-2 border-b border-line-1 pb-2.5 text-[12px] text-ink-2">
      <div className="flex flex-wrap gap-2">
        <button className="ya-btn ya-btn-secondary ya-btn-sm flex-1" data-brand-open disabled={p.disabled || busy} onClick={() => open('brands')}>
          <Bookmark size={13} aria-hidden />{t('brand.mine')}
        </button>
        <button className="ya-btn ya-btn-secondary ya-btn-sm flex-1" data-snippet-open disabled={p.disabled} onClick={() => open('snippets')}>
          <Plus size={13} aria-hidden />{t('brand.snippets')}
        </button>
      </div>
      {p.showFooter && <details data-brand-footer>
        <summary className="cursor-pointer py-1 font-medium">{t('brand.footer')}{p.layout.footer ? ' ✓' : ''}</summary>
        <fieldset disabled={p.disabled || busy} className="mt-2 min-w-0 space-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!footer.signature} data-fixed-sign onChange={e => change({ signature: e.target.checked })} />
            {t('brand.sign')}
          </label>
          <label className="block">{t('brand.follow')}
            <textarea className="ya-input mt-1 !h-auto w-full" rows={2} data-fixed-follow maxLength={1000} value={footer.follow ?? ''} onChange={e => change({ follow: e.target.value })} />
          </label>
          <label className="block">{t('brand.qr')}
            <select value={footer.image ?? ''} className="ya-input mt-1 w-full truncate" data-fixed-image onChange={e => change({ image: e.target.value || undefined })}>
              <option value="">{t('brand.noImage')}</option>
              {footer.image && !choices.some(item => item.src === footer.image) && <option value={footer.image}>{footer.caption || t('brand.current')}</option>}
              {choices.map(m => <option value={m.src} key={m.src}>{m.no} {m.alt}</option>)}
            </select>
          </label>
          <label className="relative block cursor-pointer text-brand">
            {busy ? t('panel.row.uploading') : t('brand.upload')}
            <input type="file" data-fixed-upload aria-label={t('brand.upload')} className="absolute inset-0 w-full cursor-pointer opacity-0" accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void upload(file)
              }} />
          </label>
          {footer.image && <input className="ya-input w-full" aria-label={t('brand.caption')} placeholder={t('brand.caption')} maxLength={200}
            value={footer.caption ?? ''} onChange={e => change({ caption: e.target.value })} />}
          <label className="block">{t('brand.links')}
            <textarea data-fixed-links className="ya-input mt-1 !h-auto w-full" rows={3} maxLength={12000} value={footer.recommendations ?? ''} onChange={e => change({ recommendations: e.target.value })}/>
          </label>
          {p.layout.footer && <button className="ya-link-btn" onClick={() => {
            if (window.confirm(t('brand.clearConfirm'))) p.onFooter(undefined)
          }}>{t('brand.clear')}</button>}
        </fieldset>
      </details>}
      <Dialog open={!!library} onOpenChange={next => { if (!next) setLibrary(null) }}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto !bg-surface-base sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t(brand ? 'brand.mine' : 'brand.snippets')}</DialogTitle>
            <DialogDescription>{t(brand ? 'brand.help' : 'brand.snippetHelp')}</DialogDescription>
          </DialogHeader>
          <form className="space-y-2" onSubmit={event => {
            event.preventDefault()
            if (name.trim() && (brand || snippet.trim())) write(name.trim(), brand ? p.layout : snippet)
          }}>
            <input data-brand-name className="ya-input w-full" aria-label={t('brand.name')} placeholder={t('brand.name')} maxLength={60} value={name} onChange={e => setName(e.target.value)} />
            {!brand && <textarea data-snippet-body className="ya-input !h-auto w-full font-mono text-[13px]" rows={5} aria-label={t('brand.text')} placeholder={t('brand.text')}
              value={snippet} maxLength={12000} onChange={e => setSnippet(e.target.value)} />}
            <button type="submit" data-brand-save disabled={p.disabled || !name.trim() || (!brand && !snippet.trim())} className="ya-btn ya-btn-primary ya-btn-sm">
              {t(brand ? 'brand.save' : 'brand.saveSnippet')}
            </button>
          </form>
          <ul className="divide-y divide-line-1">
            {library?.[tab].map(item => (
              <li key={item.name} className="flex items-center gap-2 py-2 text-[13px]">
                <button className="min-w-0 flex-1 truncate text-left" onClick={() => {
                  setName(item.name)
                  if ('text' in item) setSnippet(item.text)
                }}>
                  <span className="block truncate font-medium text-ink-1">{item.name}</span>
                  <span className="block truncate text-[11px] text-ink-3">{'layout' in item ? item.layout.themeId + ' · ' + item.layout.card.ratio + ' · ' + item.layout.long.width + ' px' : item.text}</span>
                </button>
                <button data-brand-apply disabled={p.disabled} className="ya-btn ya-btn-secondary ya-btn-sm shrink-0" onClick={() => {
                  if ('layout' in item) p.onApply(item.layout)
                  else p.onInsert(item.text)
                  setLibrary(null)
                }}>{t(brand ? 'brand.apply' : 'brand.insert')}</button>
                <button aria-label={t('common.delete')} className="ya-tool shrink-0 p-2" onClick={() => write(item.name)}><Trash2 size={15}/></button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  )
}
