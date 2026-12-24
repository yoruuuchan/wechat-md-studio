import { ArticleInfo } from './ArticleInfo'
import type { DocMeta } from '@/lib/types'
import { useMemo, useRef, useSyncExternalStore } from 'react'
import { isReedLocal, isReedImageUnavailable, subscribeReedImages, reedImageRevision } from '@/lib/reed-assets'
import { Link } from 'react-router'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { MaterialItem } from '@/lib/render'
import { REPO_URL } from '@/lib/brand'
import { CREDITS } from '@/lib/credits'
import { ZOOM_STEPS } from '@/lib/store'
import { CAROUSEL_RATIOS, DEFAULT_CAROUSEL_RATIO, type CarouselRatio, type SignatureConfig } from '@/lib/types'
import { useI18n } from '@/hooks/useI18n'
import type { Theme } from '@/lib/theme-kit'
import type { CardOptions } from '@/lib/cards'
import type { LongOptions } from '@/lib/long-options'
import type { CardTemplateSummary } from '@/lib/card-template-format'
import type { CardTemplateUpload } from '@/hooks/useCardTemplates'
import ThemeQuickPicker from '@/components/ThemeQuickPicker'
import CardSettings from '@/components/CardSettings'
import LongSettings from '@/components/LongSettings'
import { LanguageToggle } from '@/components/LanguageToggle'
import { ThemeToggle } from '@/components/ThemeToggle'

export type SidePanelTab = 'theme' | 'card' | 'materials' | 'titles' | 'settings'

interface Props {
  brandTools: React.ReactNode
  typographyTools: React.ReactNode
  extraImages: React.ReactNode
  /** Selected tab lives in the editor so closing the medium drawer keeps it. */
  tab: SidePanelTab
  onTabChange: (tab: SidePanelTab) => void
  /** The first tab follows the preview mode: 主题 for articles, 模板 for cards. */
  mode: 'wechat' | 'cards' | 'long'
  themeId: string
  onTheme: (id: string) => void
  renderPreview: (theme: Theme) => string
  themePanelVisible: boolean
  onOpenThemes: () => void
  cardOptions: CardOptions
  onCardOptionsChange: (options: CardOptions) => void
  cardBusy: boolean
  cardTemplates: CardTemplateUpload
  onCardTemplateUploaded: (summary: CardTemplateSummary) => void
  onCardTemplateDeleted: (template: string) => void
  longOptions: LongOptions
  onLongOptionsChange: (options: LongOptions) => void
  longBusy: boolean
  onLongTemplateUploaded: (summary: CardTemplateSummary) => void
  onLongTemplateDeleted: (template: string) => void
  materials: MaterialItem[]
  meta: DocMeta
  infoDisabled: boolean
  onSaveInfo: (base: DocMeta, next: DocMeta) => boolean
  sig: SignatureConfig
  onDefaultLayout: () => void
  onSig: (s: SignatureConfig) => void
  syncScroll: boolean
  onSyncScrollChange: (v: boolean) => void
  zoom: number
  onZoomChange: (z: number) => void
  onJump: (line: number) => void
  onCopyTitle: (t: string) => void
  onUpload: (files: File[], item: MaterialItem) => void
  /** Clear this image's src, leaving the placeholder (carousel slides). */
  onClear: (item: MaterialItem) => void
  /** Remove the whole image line (standalone images). */
  onRemove: (item: MaterialItem) => void
  /** Re-open the cropper for an already uploaded image. */
  onRecrop: (item: MaterialItem) => void
  onPublishImage: (item: MaterialItem) => void
  /** Change the frame ratio of a whole carousel. */
  onCarouselRatio: (carouselOrdinal: number, ratio: CarouselRatio) => void
  uploadingKey: string | null
  onOpenRemoteMcp: () => void
  remoteConnected: boolean
  /** Replay the first-run tour from the settings tab. */
  onStartOnboarding: () => void
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="ya-eyebrow mb-2">{children}</p>
}

export default function SidePanel(p: Props) {
  const { t } = useI18n()
  useSyncExternalStore(subscribeReedImages, reedImageRevision)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingRef = useRef<MaterialItem | null>(null)

  const pick = (item: MaterialItem) => {
    pendingRef.current = item
    fileRef.current?.click()
  }

  // Group into carousels plus loose images, so each carousel gets one ratio control.
  const groups = useMemo(() => {
    const out: { key: string; ratio?: CarouselRatio; ordinal?: number; items: MaterialItem[] }[] = []
    let current: (typeof out)[number] | null = null
    for (const m of p.materials) {
      if (m.carouselOrdinal) {
        if (!current || current.ordinal !== m.carouselOrdinal) {
          current = { key: `carousel-${m.carouselOrdinal}`, ratio: m.ratio, ordinal: m.carouselOrdinal, items: [] }
          out.push(current)
        }
        current.items.push(m)
      } else {
        current = null
        out.push({ key: `image-${m.no}`, items: [m] })
      }
    }
    return out
  }, [p.materials])

  const rowButtons = (m: MaterialItem) => {
    const uploading = p.uploadingKey === `${m.no}-${m.alt}`
    return (
      <span className="flex shrink-0 items-center gap-1">
        {m.hasSrc && (
          <>
            <button
              onClick={() => p.onRecrop(m)}
              disabled={uploading}
              title={t('panel.row.recropTitle')}
              className="ya-btn-ghost ya-btn ya-btn-sm"
            >
              {t('panel.row.recrop')}
            </button>
            <button
              onClick={() => {
                // Anything inside a multi-image block keeps its placeholder: a
                // grid or a strip with a hole in it is still a layout, whereas
                // deleting the line would quietly change how many cells there are.
                const multi = m.kind !== '单图'
                const what = multi ? t('panel.row.deleteMultiConfirm') : t('panel.row.deleteSingleConfirm')
                if (window.confirm(what)) (multi ? p.onClear : p.onRemove)(m)
              }}
              disabled={uploading}
              title={m.kind !== '单图' ? t('panel.row.clearTitle') : t('panel.row.removeTitle')}
              className="ya-link-btn danger !text-[12px] disabled:opacity-50"
            >
              {t('common.delete')}
            </button>
          </>
        )}
        <button
          onClick={() => pick(m)}
          disabled={uploading}
          className="ya-btn-secondary ya-btn ya-btn-sm"
        >
          {uploading ? t('panel.row.uploading') : m.hasSrc ? t('panel.row.replace') : t('panel.row.upload')}
        </button>
      </span>
    )
  }

  const materialRow = (m: MaterialItem) => (
    <li key={m.no} className="rounded-xl bg-surface-sunken px-3 py-2" style={{ boxShadow: 'var(--shadow-inset)' }}>
      <div className="flex items-center gap-2">
        <button
          data-material-jump={m.no}
          data-material-line={m.line}
          onClick={() => p.onJump(m.line)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          title={t('panel.row.jumpTitle')}
        >
          <span className="shrink-0 rounded-md bg-brand-100 px-1.5 py-0.5 text-[12px] font-medium tabular-nums text-brand">{m.no}</span>
          <span className="text-[12px] text-ink-3">
            {t(m.kind === '单图' ? 'panel.kind.single' : m.kind === '轮播' ? 'panel.kind.carousel' : 'panel.kind.gallery')}
          </span>
          {isReedLocal(m.src) || isReedImageUnavailable(m.src) ? (
            <span className="ml-auto shrink-0 rounded-md bg-warn-100 px-1.5 text-[11px] text-warn-700">
              {t(isReedLocal(m.src) ? 'reed.local' : 'reed.broken')}
            </span>
          ) : m.hasSrc ? (
            <span className="ml-auto shrink-0 rounded-md bg-ok-100 px-1.5 text-[11px] text-ok-700">{t('panel.row.uploaded')}</span>
          ) : (
            <span className="ml-auto shrink-0 rounded-md bg-warn-100 px-1.5 text-[11px] text-warn-700">{t('panel.row.pending')}</span>
          )}
        </button>
      </div>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-1">{m.desc}</p>
      {(isReedLocal(m.src) || isReedImageUnavailable(m.src)) && (
        <button data-reed-upload={m.no} className="ya-link-btn mt-1 text-xs" disabled={!!p.uploadingKey}
          onClick={() => p.onPublishImage(m)}>{t('reed.upload')}</button>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[12px] text-ink-3">{m.alt || t('common.unnamed')}</span>
        {rowButtons(m)}
      </div>
    </li>
  )

  return (
    <aside data-onboarding="sidebar" className="flex h-full w-full flex-col border-l border-line-2 bg-surface-base">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          if (files.length && pendingRef.current) p.onUpload(files, pendingRef.current)
          e.target.value = ''
        }}
      />
      <Tabs value={p.tab} onValueChange={(value) => p.onTabChange(value as SidePanelTab)} className="flex h-full flex-col">
        <div className="border-b border-line-2 px-3 pt-3">
          <TabsList className="h-8 w-full rounded-xl bg-surface-sunken" style={{ boxShadow: 'var(--shadow-inset)' }}>
            {p.mode === 'wechat' ? (
              <TabsTrigger data-side-tab="theme" value="theme" title={t('panel.tab.theme')} className="min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-1 text-[12px]"><span className="truncate">{t('panel.tab.theme')}</span></TabsTrigger>
            ) : (
              <TabsTrigger data-side-tab="card" value="card" title={t('panel.tab.cards')} className="min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-1 text-[12px]"><span className="truncate">{t('panel.tab.cards')}</span></TabsTrigger>
            )}
            <TabsTrigger data-side-tab="materials" value="materials" title={t('panel.tab.materials')} className="min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-1 text-[12px]"><span className="truncate">{t('panel.tab.materials')}</span></TabsTrigger>
            <TabsTrigger data-side-tab="titles" value="titles" title={t('panel.tab.titles')} className="min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-1 text-[12px]"><span className="truncate">{t('panel.tab.titles')}</span></TabsTrigger>
            <TabsTrigger data-side-tab="settings" value="settings" title={t('panel.tab.settings')} className="min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-1 text-[12px]"><span className="truncate">{t('panel.tab.settings')}</span></TabsTrigger>
          </TabsList>
        </div>

        {p.mode === 'wechat' ? (
          <TabsContent value="theme" data-theme-scroll className="m-0 min-h-0 flex-1 overflow-y-auto p-3">
            {p.brandTools}
            {p.typographyTools}
            <ThemeQuickPicker
              themeId={p.themeId}
              onTheme={p.onTheme}
              renderPreview={p.renderPreview}
              onOpenThemes={p.onOpenThemes}
              visible={p.themePanelVisible}
            />
          </TabsContent>
        ) : (
          <TabsContent value="card" className="m-0 min-h-0 flex-1 overflow-y-auto p-3">
              {p.brandTools}
              {p.mode === 'long' ? (
                <LongSettings
                  options={p.longOptions}
                  onOptionsChange={p.onLongOptionsChange}
                  busy={p.longBusy}
                  templates={p.cardTemplates}
                  onTemplateUploaded={p.onLongTemplateUploaded}
                  onTemplateDeleted={p.onLongTemplateDeleted}
                />
              ) : (
            <CardSettings options={p.cardOptions} onOptionsChange={p.onCardOptionsChange} busy={p.cardBusy}
              templates={p.cardTemplates} onTemplateUploaded={p.onCardTemplateUploaded}
              onTemplateDeleted={p.onCardTemplateDeleted} />
              )}
          </TabsContent>
        )}

        <TabsContent value="materials" className="m-0 min-h-0 flex-1 overflow-y-auto p-3">
          {p.extraImages}
          <Label>{t('panel.materials.label')}</Label>
          <p className="mb-2.5 mt-1 text-[11px] leading-relaxed text-ink-3">
            {t('panel.materials.notice')}
            <Link
              to="/terms"
              className="ml-1 whitespace-nowrap text-brand underline decoration-brand/40 underline-offset-2"
            >
              {t('panel.materials.guideLink')}
            </Link>
          </p>
          {p.materials.length === 0 ? (
            <p className="ya-well p-3 text-[13px] leading-relaxed text-ink-3">
              {t('panel.materials.emptyA')}
              <code className="rounded bg-surface-sunken px-1">{t('panel.materials.emptyCode')}</code>
              {t('panel.materials.emptyB')}
            </p>
          ) : (
            <div className="space-y-3">
              {groups.map((g) => (
                <div key={g.key}>
                  {g.ordinal && (
                    <div className="ya-well mb-1.5 flex items-center gap-2 !rounded-xl px-2 py-1.5">
                      <span className="text-[12px] text-ink-2">{t('panel.carousel.n', { n: g.ordinal })}</span>
                      <select
                        value={g.ratio ?? DEFAULT_CAROUSEL_RATIO}
                        onChange={(e) => p.onCarouselRatio(g.ordinal!, e.target.value as CarouselRatio)}
                        title={t('panel.carousel.ratioTitle')}
                        className="rounded-md border-none bg-surface-elevated px-1.5 py-0.5 text-[12px] tabular-nums text-ink-1 outline-none"
                        style={{ boxShadow: 'var(--shadow-flat)' }}
                      >
                        {CAROUSEL_RATIOS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <span className="ml-auto text-[11px] text-ink-3">{t('panel.carousel.group')}</span>
                    </div>
                  )}
                  <ul className="space-y-1.5">{g.items.map(materialRow)}</ul>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="titles" className="m-0 min-h-0 flex-1 overflow-y-auto p-3">
          <ArticleInfo meta={p.meta} disabled={p.infoDisabled} onSave={p.onSaveInfo} />
          {p.meta.author && <p className="mb-3 text-[13px] text-ink-2">{t('info.author')} · {p.meta.author}</p>}
          <Label>{t('panel.titles.label')}</Label>
          {p.meta.titles.filter(Boolean).length === 0 ? (
            <p className="ya-well p-3 text-[12px] leading-relaxed text-ink-3">{t('info.empty')}</p>
          ) : (
            <ul className="space-y-1.5">
              {p.meta.titles.filter(Boolean).map((title, i) => (
                <li key={i} className="flex items-start gap-2 rounded-xl bg-surface-sunken px-3 py-2" style={{ boxShadow: 'var(--shadow-inset)' }}>
                  {i === 0 && <span className="mt-0.5 shrink-0 rounded-md bg-brand-100 px-1.5 text-[10px] text-brand">{t('panel.titles.recommended')}</span>}
                  <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-ink-1">{title}</p>
                  <button
                    onClick={() => p.onCopyTitle(title)}
                    className="ya-link-btn shrink-0"
                  >
                    {t('common.copy')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {p.meta.cover && (
            <>
              <div className="mt-4"><Label>{t('panel.cover.label')}</Label></div>
              <p className="ya-well p-3 text-[12px] leading-relaxed text-ink-2">{p.meta.cover}</p>
            </>
          )}
          <div className="mt-4"><Label>{t('panel.sig.label')}</Label></div>
          <div className="space-y-2">
            {(
              [
                ['layout', t('panel.sig.layout')],
                ['proof', t('panel.sig.proof')],
                ['review', t('panel.sig.review')],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <span className="w-8 shrink-0 text-[12px] text-ink-2">{label}</span>
                <input
                  value={p.sig[key]}
                  onChange={(e) => p.onSig({ ...p.sig, [key]: e.target.value })}
                  className="ya-input min-w-0 flex-1 !h-9"
                  maxLength={120}
                  placeholder={t('panel.sig.placeholder')}
                />
              </label>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-3">
            {t('panel.sig.note')}
            <button type="button" data-default-layout className="ya-link-btn mt-2 block" onClick={p.onDefaultLayout}>
              {t('layout.makeDefault')}
            </button>
          </p>
        </TabsContent>

        <TabsContent value="settings" className="m-0 min-h-0 flex-1 overflow-y-auto p-3">
          {/* 外观与语言 moved here from the 更多 menu; the rows copy the zoom
              row below so the new group looks native to this tab. */}
          <Label>{t('topbar.moreLook')}</Label>
          <div className="space-y-1.5">
            <div
              data-settings-item="language"
              className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken px-3 py-2"
              style={{ boxShadow: 'var(--shadow-inset)' }}
            >
              <span className="text-[12px] text-ink-1">{t('lang.group')}</span>
              <LanguageToggle />
            </div>
            <div
              data-settings-item="appearance"
              className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken px-3 py-2"
              style={{ boxShadow: 'var(--shadow-inset)' }}
            >
              <span className="text-[12px] text-ink-1">{t('theme.group')}</span>
              <ThemeToggle />
            </div>
          </div>
          <div className="mt-4"><Label>{t('panel.settings.experience')}</Label></div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken px-3 py-2" style={{ boxShadow: 'var(--shadow-inset)' }}>
              <span className="text-[12px] text-ink-1">{t('panel.settings.syncScroll')}</span>
              <button
                onClick={() => p.onSyncScrollChange(!p.syncScroll)}
                aria-pressed={p.syncScroll}
                title={p.syncScroll ? t('panel.settings.syncScrollOnTitle') : t('panel.settings.syncScrollOffTitle')}
                className={`rounded-lg px-2.5 py-0.5 text-[12px] transition-colors ${
                  p.syncScroll ? 'text-ink-1' : 'text-ink-4 hover:text-ink-3'
                }`}
                style={p.syncScroll ? { boxShadow: 'inset 0 0 0 1.5px var(--primary-500)' } : { boxShadow: 'var(--shadow-inset)' }}
              >
                {p.syncScroll ? t('panel.settings.syncScrollOn') : t('panel.settings.syncScrollOff')}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken px-3 py-2" style={{ boxShadow: 'var(--shadow-inset)' }}>
              <span className="text-[12px] text-ink-1">{t('panel.settings.zoom')}</span>
              <select
                value={p.zoom}
                onChange={(e) => p.onZoomChange(Number(e.target.value))}
                title={t('panel.settings.zoomTitle')}
                className="rounded-md border-none bg-surface-elevated px-1.5 py-0.5 text-[12px] tabular-nums text-ink-1 outline-none"
                style={{ boxShadow: 'var(--shadow-flat)' }}
              >
                {ZOOM_STEPS.map((z) => (
                  <option key={z} value={z}>{z}%</option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken px-3 py-2" style={{ boxShadow: 'var(--shadow-inset)' }}>
              <span className="text-[12px] text-ink-1">{t('panel.settings.tour')}</span>
              <button
                data-tour-restart
                onClick={p.onStartOnboarding}
                className="ya-btn ya-btn-secondary ya-btn-sm"
              >
                {t('panel.settings.tourRestart')}
              </button>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-3">
            {t('panel.settings.zoomNote')}
          </p>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-3">
            {t('panel.settings.tourNote')}
          </p>
          <details className="ya-well mt-4 p-3">
            <summary className="cursor-pointer text-[12px] font-medium text-ink-2">{t('panel.settings.advanced')}</summary>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-3">{t('panel.settings.advancedNote')}</p>
            <button data-open-remote-mcp onClick={p.onOpenRemoteMcp} className="ya-btn ya-btn-secondary mt-3">
              {p.remoteConnected ? t('panel.settings.advancedManage') : t('panel.settings.advancedCreate')}
            </button>
          </details>
          <div className="mt-4"><Label>{t('panel.feedback.label')}</Label></div>
          <div className="ya-well p-3">
            <p className="text-[12px] leading-relaxed text-ink-2">
              {t('panel.feedback.note')}
            </p>
            <Link data-open-feedback to="/feedback" className="ya-btn ya-btn-primary ya-btn-sm mt-2.5 inline-flex">
              {t('panel.feedback.open')}
            </Link>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
              {t('panel.feedback.starPrefix')}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="mx-0.5 text-brand underline decoration-brand/40 underline-offset-2"
              >
                {t('panel.feedback.star')}
              </a>
              {t('panel.feedback.issueMiddle')}
              <a
                href={`${REPO_URL}/issues`}
                target="_blank"
                rel="noreferrer"
                className="mx-0.5 text-brand underline decoration-brand/40 underline-offset-2"
              >
                {t('panel.feedback.issue')}
              </a>
              {t('panel.feedback.issueSuffix')}
            </p>
          </div>
          <div className="mt-4"><Label>{t('panel.credits.label')}</Label></div>
          <p className="ya-well p-3 text-[12px] leading-relaxed text-ink-2">
            {t('panel.credits.bodyLead')}
            {CREDITS.map((c) => c.name).join(t('common.listSep'))}
            {t('panel.credits.bodyTail', {
              n: CREDITS.length,
              licenses: [...new Set(CREDITS.map((c) => c.license))].join(' / '),
            })}
            <Link
              to="/references"
              className="ml-1 whitespace-nowrap text-brand underline decoration-brand/40 underline-offset-2"
            >
              {t('panel.credits.link')}
            </Link>
          </p>
          <div className="mt-4"><Label>{t('panel.terms.label')}</Label></div>
          <p className="ya-well p-3 text-[12px] leading-relaxed text-ink-2">
            {t('panel.terms.body')}
            <Link
              to="/terms"
              className="ml-1 whitespace-nowrap text-brand underline decoration-brand/40 underline-offset-2"
            >
              {t('panel.terms.link')}
            </Link>
          </p>
        </TabsContent>
      </Tabs>
    </aside>
  )
}
