import { articleLayoutSchema } from '@contracts/article-layout'
import { layoutTexts } from '@contracts/brand'
import type { EditionMode, Editions } from '@contracts/edition'
import { BrandPanel } from '@/components/BrandPanel'
import { TypographyPanel } from '@/components/TypographyPanel'
import { LocalThumbnail, VersionTools } from '@/components/VersionTools'
import { publication } from '@/lib/publication'
import { editionSourceLine } from '@/lib/edition'
import { checkpointBeforeReplace } from '@/lib/doc-history'
import { sameLayout } from '@contracts/article-layout'
import { ReedError, isReedImageUnavailable, readReedImage, saveReedImage, isReedLocal } from '@/lib/reed-assets'
import { showPackageReceipt } from '@/lib/reed-receipt'
import { keepParagraphs } from '@/lib/plain-paste'
import { lazy, Suspense, useCallback, useEffect, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { Toaster, toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import TopBar from '@/components/TopBar'
import EditorPane, { type EditorHandle, type EditorViewState } from '@/components/EditorPane'
import MarkdownToolbar, { type BrushMode, type ToolbarAction, type ToolbarState } from '@/components/MarkdownToolbar'
import PreviewPane from '@/components/PreviewPane'
import SidePanel, { type SidePanelTab } from '@/components/SidePanel'
import type { PublishAction } from '@/components/PublishPreflight'
import { withVisibleUrls, type StaticOutput } from '@/lib/static-output'
import { buildPreflight, type DiagramState, type PreflightLocation, type PreflightReport } from '@/lib/preflight'
import { useSyncScroll, type PreviewScrollHandle } from '@/hooks/useSyncScroll'
import { createMathRenderer, documentFormulas, type MathSnapshot } from '@/lib/math'
import {
  diagramOf,
  loadDiagramCache,
  rememberDiagram,
  saveDiagramCache,
  type DiagramCache,
} from '@/lib/diagram'
import { renderDiagramPng } from '@/lib/diagram-raster'
import { parseMarkdown, readDocMeta } from '@/lib/parse'
import { writeArticleInfo } from '@/lib/article-info'
import {
  applyBrush,
  blockAtLine,
  blockCharRange,
  buildCarousel,
  buildCodeFence,
  buildGallery,
  buildImagePlaceholder,
  buildMath,
  buildMermaid,
  buildTable,
  clearInline,
  convertBlocksTo,
  inlineStateAt,
  lineOfOffset,
  lineStarts,
  setTableAlign,
  snapshotAt,
  tableAt,
  toBlockInfo,
  toggleInline,
  toggleLink,
  toggleList,
  type BrushSnapshot,
  type EditResult,
} from '@/lib/md-format'
import {
  renderDoc,
  collectMaterials,
  clearImageSrc,
  removeImageLine,
  setCarouselRatio,
  type MaterialItem,
} from '@/lib/render'
import { useActiveTheme } from '@/hooks/useActiveTheme'
import type { Theme } from '@/lib/theme-kit'
import { cleanHtml, copyPlain, copyRichText, downloadFile, previewPage } from '@/lib/clipboard'
import { applyZoom, createDoc, uid, loadSettings, saveSettings, type DocRecord } from '@/lib/store'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import PaneSwitcher, { type EditorPaneId } from '@/components/PaneSwitcher'
import { useDocs, UNDO_DELETE_MS, type BundleCloudResult } from '@/hooks/useDocs'
import { useRemoteMcp } from '@/hooks/useRemoteMcp'
import { useAuth } from '@/hooks/useAuth'
import { trpc } from '@/providers/trpc'
import { MaxImageBytes } from '@contracts/constants'
import {
  blobToBase64,
  formatBytes,
  prepareForUpload,
  cropToRatio,
  fileFromImageUrl,
  filenameForMime,
  resolveImgSrc,
} from '@/lib/image'
import type { UploadSizeChoice } from '@/lib/image-compress'
import { DEFAULT_CAROUSEL_RATIO, type Block, type CarouselRatio, type Doc } from '@/lib/types'
import { ArticlePicks } from '@/hooks/useTemplateCustom'
import { applyBrand, newLayout, readLayout, previousLayout, saveLayoutDefault, updateArticle, type ArticleLayout } from '@/lib/article-layout'
import {
  applyImageWriteTarget,
  applyInsertWriteTarget,
  captureImageWriteTarget,
  captureInsertWriteTarget,
  mapWriteTarget,
  type WriteTarget,
} from '@/lib/upload-writeback'
import { useI18n } from '@/hooks/useI18n'
import { useEditorLayout } from '@/hooks/use-mobile'
import { useCardTemplates } from '@/hooks/useCardTemplates'
import { withTemplate, type CardOptions } from '@/lib/cards'
import { isPublicCardTemplateId } from '@/lib/public-card-templates'
import { MOTION_EMBED_URL } from '@/lib/motion'
import MotionFrame from '@/components/MotionFrame'
import {
  reconcileCardOptions,
} from '@/lib/card-options'
import type { CardsStatus, CardsViewHandle } from '@/components/CardsView'
import type { LongStatus, LongImageViewHandle } from '@/components/LongImageView'
import {
  DEFAULT_LONG_OPTIONS, reconcileLongOptions, type LongOptions,
} from '@/lib/long-options'
import { getLoadedLongTemplate } from '@/lib/card-template'

const EditionDialog = lazy(() => import('@/components/EditionDialog').then(m => ({ default: m.EditionDialog })))
const CardsView = lazy(() => import('@/components/CardsView'))
const LongImageView = lazy(() => import('@/components/LongImageView'))
const RatioPicker = lazy(() => import('@/components/RatioPicker'))
const ManualCropper = lazy(() => import('@/components/ManualCropper'))
const PublishPreflight = lazy(() => import('@/components/PublishPreflight'))
const ReedExport = lazy(() => import('@/components/ReedExport'))
const AiWritingDialog = lazy(() => import('@/components/AiWritingDialog'))
const AiDiagramDialog = lazy(() => import('@/components/AiDiagramDialog'))
const RemoteMcpDialog = lazy(() => import('@/components/RemoteMcpDialog'))
const OnboardingTour = lazy(() => import('@/components/OnboardingTour'))

function plainTextOf(html: string): string {
  const div = document.createElement('div')
  div.innerHTML = html
  return div.textContent || ''
}

// 三栏各自的拖拽宽度，跨刷新记住。布局以 panel id 为键；侧栏折叠时它的记录
// 留着，下次打开先按 defaultSize 恢复。
const LAYOUT_KEY = 'mopai.layout.v1'
type ImportKind = 'markdown' | 'docx' | 'bundle' | 'reed'

interface PublishRequest {
  kind: PublishAction
  index?: number
  output?: StaticOutput
  report: PreflightReport
  isCurrent: () => boolean
}
const IMPORT_ACCEPT: Record<ImportKind, string> = {
  markdown: '.md,.markdown,.txt',
  docx: '.docx',
  bundle: '.json',
  reed: '.reed',
}

function loadLayout(): Record<string, number> | undefined {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    return raw ? (JSON.parse(raw) as Record<string, number>) : undefined
  } catch {
    return undefined
  }
}

/** When the cloud version of a conflicted article was last written. */
function formatMoment(ts: number, unknownLabel: string): string {
  if (!ts) return unknownLabel
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The cloud side of a conflict can be megabytes; a long look, not a full one. */
const CONFLICT_PREVIEW_CHARS = 20_000

/** How long the copy button keeps its confirmation. */
const COPIED_FEEDBACK_MS = 1500

/** One pending upload: the files, where they go, and whether a ratio is required. */
interface FrameTask {
  files: File[]
  mode: 'carousel' | 'loose'
  /** The article that was open when the upload started; write-back must target it. */
  docId: string
  /** Which sidebar slot was clicked; absent for a plain drag-and-drop. */
  item?: MaterialItem
  /** Ratio already fixed by the carousel, if it has one. */
  locked?: CarouselRatio
  /** Ratio chosen in the picker, carried over to the manual cropper. */
  ratio?: CarouselRatio | null
  /**
   * Set when re-cropping an existing image. The stored object keeps its old key
   * after the new one is uploaded, so this is what lets us tell the owner that
   * the previous copy is now unreferenced.
   */
  replacedKey?: string
  /**
   * Upload-size choice confirmed in the picker. Only the no-crop path consumes
   * it — a cropped image is re-encoded at its frame's own resolution.
   */
  uploadSize?: UploadSizeChoice
  /**
   * Document position a drop landed on, so the image goes where it was dropped
   * rather than wherever the cursor last was. Null for a clipboard paste.
   */
  at?: number | null
}

export default function EditorPage() {
  const { t } = useI18n()
  /**
   * Three placements by window width: one pane at a time on a phone, editor +
   * preview with the images/settings drawer in the middle, and the original
   * three columns on a wide window. The top bar switches separately at 1440.
   */
  const { mode } = useEditorLayout()
  const wide = mode === 'wide'
  const medium = mode === 'medium'
  const phone = mode === 'phone'
  const [pane, setPane] = useState<EditorPaneId>('editor')
  /** The images/settings drawer is only part of the medium layout. */
  const [sideDrawerOpen, setSideDrawerOpen] = useState(false)
  /** Owned here so closing the drawer does not reset the selected tab. */
  const [sideTab, setSideTab] = useState<SidePanelTab>('theme')
  const [settings, setSettings] = useState(loadSettings)
  const [panelOpen, setPanelOpen] = useState(true)
  // The tour is now opt-in.
  const [tourRun, setTourRun] = useState(0)
  const startTour = useCallback(() => setTourRun((n) => n + 1), [])
  const endTour = useCallback(() => setTourRun(0), [])
  // Read once at mount: the group is uncontrolled, later drags come back
  // through onLayoutChange.
  const [initialLayout] = useState(loadLayout)
  const layoutRef = useRef<Record<string, number>>(initialLayout ?? {})
  const [previewWidth, setPreviewWidth] = useState<375 | 677>(375)
  const [previewMode, setPreviewMode] = useState<'wechat' | 'cards' | 'long'>('wechat')
  /** The embedded composer is up; previewMode stays on article or cards. */
  const [motionOpen, setMotionOpen] = useState(false)
  /** Created on first use and kept mounted, so the composer keeps its work. */
  const [motionMounted, setMotionMounted] = useState(false)
  const cardTemplates = useCardTemplates({
    loadPublic: previewMode === 'cards' || previewMode === 'long',
    kind: previewMode === 'long' ? 'long' : 'card',
  })
  const [longStatus, setLongStatus] = useState<LongStatus>({
    ready: false, layoutReady: false, busy: false, pending: true, failed: false, error: false,
    height: 0, sections: 0, split: 0, progress: { phase: 'measure', done: 0, total: 0 },
  })
  const [cardsStatus, setCardsStatus] = useState<CardsStatus>({
    ready: false, busy: false, total: 0, failed: false, error: false, progress: { done: 0, total: 0 },
  })
  const [copied, setCopied] = useState(false)
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)
  const [frameTask, setFrameTask] = useState<FrameTask | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  // The conflict dialog opens by itself when a save comes back conflicting, and
  // can be postponed (the pending conflict stays visible as a bar over the
  // editor) — deciding is required before that article syncs again.
  const [conflictOpen, setConflictOpen] = useState(false)
  const [aiWritingOpen, setAiWritingOpen] = useState(false)
  const [aiDiagramOpen, setAiDiagramOpen] = useState(false)
  const [editing, setEditing] = useState<{ id: string; mode: EditionMode; line?: number } | null>(null)
  const [pickBlock, setPickBlock] = useState<string | null>(null)
  const [mcpTarget, setMcpTarget] = useState<EditionMode>()
  const [remoteMcpOpen, setRemoteMcpOpen] = useState(false)
  const [packDocs, setPackDocs] = useState<DocRecord[] | null>(null)
  const [importKind, setImportKind] = useState<ImportKind>('markdown')
  const importKindRef = useRef<ImportKind>('markdown')
  const importRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<EditorHandle>(null)
  const previewRef = useRef<PreviewScrollHandle>(null)
  const cardsViewRef = useRef<CardsViewHandle>(null)
  const longImageViewRef = useRef<LongImageViewHandle>(null)
  /**
   * Live editor state for the toolbar: the selection, and how deep the undo
   * history is. Reported by EditorPane on every transaction.
   */
  const [viewState, setViewState] = useState<EditorViewState | null>(null)
  /** Format brush: off, one painting, or locked for a run of paintings. */
  const [brush, setBrush] = useState<BrushMode>('off')
  /** What the brush captured when it was armed; read again on every painting. */
  const brushRef = useRef<BrushSnapshot | null>(null)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, isAuthenticated, isLoading: authLoading, isFetching: authFetching, logout } = useAuth()

  // An agent hands the owner `<origin>/?doc=<id>`; this is where that lands.
  const deepLinkId = searchParams.get('doc')
  const clearDeepLink = useCallback(() => {
    // Drop the parameter once it has been applied, so the address bar does not
    // keep naming an article she has since switched away from.
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('doc')
        return next
      },
      { replace: true },
    )
  }, [setSearchParams])

  const {
    docs,
    setDocs,
    activeId,
    setActiveId,
    activeDoc,
    contentReadable,
    contentReadiness,
    contentReadinessFor,
    retryContent,
    retryLocalBodies,
    retryingLocal,
    activeConflict,
    resolveConflictKeepLocal,
    resolveConflictUseRemote,
    resolveConflictKeepBoth,
    hydrateAllForExport,
    saveStatus,
    retryCloudSave,
    localFault,
    notice,
    clearNotice,
    hasUnsavedChanges,
    neverSaved,
    addDoc,
    addSampleDoc,
    removeDoc,
    trashDocs,
    trashError,
    restoreDoc,
    purgeDoc,
    undoRemove,
    saveCurrentToDrafts,
    importBundle,
    retryBundleImport,
  } = useDocs({
    enabled: isAuthenticated,
    deepLinkId,
    onDeepLinkSettled: clearDeepLink,
    authPending: authLoading || authFetching,
  })

  const remoteMcp = useRemoteMcp({ docs, activeId, setDocs })
  const remoteConflictKey = remoteMcp.conflict ? `${activeId}:${remoteMcp.conflict.hash}` : null
  useEffect(() => {
    if (remoteConflictKey) setRemoteMcpOpen(true)
  }, [remoteConflictKey])

  const uploadMutation = trpc.storage.upload.useMutation()

  // Loose uploads that the original tier cannot send: the server rejects any
  // single image over the shared cap, so the framing dialog warns and blocks it
  // instead of letting the upload fail. Only files that would skip cropping are
  // considered — a crop re-encodes below the cap either way.
  const oversizeUpload = useMemo(() => {
    if (!frameTask || frameTask.mode !== 'loose') return null
    const over = frameTask.files.filter((f) => f.size > MaxImageBytes)
    return over.length ? { maxBytes: Math.max(...over.map((f) => f.size)) } : null
  }, [frameTask])

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => applyZoom(settings.zoom), [settings.zoom])
  // Deferred handlers capture the id of the document that opened their control.
  const [legacyLayout] = useState(() => previousLayout(settings))
  const layout = activeDoc?.layout ?? legacyLayout
  const changeLayout = useCallback((fn: (old: ArticleLayout) => ArticleLayout) => {
    if (!activeId || !contentReadable) return
    setDocs(ds => ds.map(doc => {
      if (doc.id !== activeId || doc.contentLoaded === false) return doc
      const old = doc.layout ?? legacyLayout
      const next = fn(old)
      return sameLayout(old, next) ? doc : updateArticle(doc, { layout: next })
    }))
  }, [activeId, contentReadable, legacyLayout, setDocs])
  const articlePicks = useMemo(() => ({
    store: layout.picks,
    update: (change: (picks: ArticleLayout['picks']) => ArticleLayout['picks']) =>
      changeLayout(old => ({ ...old, picks: change(old.picks) })),
  }), [layout.picks, changeLayout])
  const setCardOptions = (value: CardOptions | ((old: CardOptions) => CardOptions)) =>
    changeLayout(old => ({ ...old, card: typeof value === 'function' ? value(old.card) : value }))
  const setLongOptions = (value: LongOptions | ((old: LongOptions) => LongOptions)) =>
    changeLayout(old => ({ ...old, long: typeof value === 'function' ? value(old.long) : value }))
  // A missing local package must not overwrite a choice that works on another device.
  const availableTemplates = useMemo(() => new Set([
    ...cardTemplates.templates.map(item => item.template),
    ...cardTemplates.publicTemplates.map(item => item.template),
  ]), [cardTemplates.templates, cardTemplates.publicTemplates])
  const publicPending = cardTemplates.publicLoading ||
    (!cardTemplates.publicError && !cardTemplates.publicTemplates.length)
  const cardOptions = useMemo(() => cardTemplates.kind !== 'card' || cardTemplates.loading ||
    (isPublicCardTemplateId(layout.card.template) && publicPending) ? layout.card
    : reconcileCardOptions(layout.card, availableTemplates),
  [layout.card, availableTemplates, cardTemplates.kind, cardTemplates.loading, publicPending])
  const longOptions = useMemo(() => cardTemplates.kind !== 'long' || cardTemplates.loading || publicPending
    ? layout.long : reconcileLongOptions(layout.long, availableTemplates),
  [layout.long, availableTemplates, cardTemplates.kind, cardTemplates.loading, publicPending])
  const location = useLocation()
  useEffect(() => {
    const choice = location.state?.articleTheme as { id: string; themeId: string } | undefined
    if (!choice || !contentReadable || !activeId) return
    if (choice.id && choice.id !== activeId) {
      if (docs.some(doc => doc.id === choice.id)) { setActiveId(choice.id); return }
      toast.error(t('layout.notFound'))
    } else changeLayout(old => ({ ...old, themeId: choice.themeId }))
    navigate('/', { replace: true, state: null })
  }, [activeId, changeLayout, contentReadable, docs, location.state, navigate, setActiveId, t])

  // The article behind an agent's link only exists on the server, so it needs a
  // session. Hand the id to the login page in the URL and let it come back.
  //
  // isFetching matters as much as isLoading here: auth.me caches `null` for a
  // signed-out visitor, so isLoading is already false while the refetch that
  // follows a successful login is still in flight. Redirecting on that stale
  // answer throws a freshly signed-in owner straight back to /login.
  useEffect(() => {
    if (!deepLinkId || authLoading || authFetching || isAuthenticated) return
    navigate(`/login?doc=${encodeURIComponent(deepLinkId)}`, { replace: true })
  }, [deepLinkId, authLoading, authFetching, isAuthenticated, navigate])

  useEffect(() => {
    if (!notice) return
    toast.info(notice, { duration: 6000 })
    clearNotice()
  }, [notice, clearNotice])

  // A conflict on the open article pulls the dialog up on its own; a postponed
  // one leaves the bar above the editor until it is resolved.
  const conflictKey = activeConflict ? `${activeId}:${activeConflict.hash}` : null
  useEffect(() => {
    if (conflictKey) setConflictOpen(true)
  }, [conflictKey])

  // 主题实现按需加载：自研/手写主题同步可用，导入主题只拉取它所属的 pack。
  // pack 未到时先用 golden 兜底，正文、保存与复制都不等主题。
  const { theme, error: themeError, retry: retryTheme } = useActiveTheme(layout.themeId)

  useEffect(() => {
    if (!themeError) {
      toast.dismiss('theme-load-error')
      return
    }
    toast.error(t('editor.toast.themeFailed'), {
      id: 'theme-load-error',
      description: t('editor.toast.themeFailedDesc'),
      duration: Infinity,
      action: { label: t('common.retry'), onClick: retryTheme },
    })
  }, [themeError, retryTheme, t])

  // Parsing, rendering and the materials list are all O(document) and used to run
  // on every keystroke. Deferring the content keeps the keystroke itself on the
  // urgent path; the preview simply catches up a frame later. Reads that write
  // back into the source deliberately use activeDoc.content, never this.
  const deferredDoc = useDeferredValue(activeDoc)
  const deferredContent = (deferredDoc?.id === activeDoc?.id ? deferredDoc : activeDoc)?.content ?? ''
  const edition = useMemo(() => publication(deferredContent, previewMode, { editions: layout.editions, footer: layout.footer }),
    [deferredContent, previewMode, layout.editions, layout.footer])
  const parsed = edition.doc
  const sourceDoc = useMemo(() => edition.changed || Number.isFinite(edition.footerLine) ? parseMarkdown(deferredContent) : parsed,
    [edition.changed, edition.footerLine, deferredContent, parsed])

  // MathJax is tens of megabytes of dependencies, so it loads on the first
  // article that actually contains a formula and every result is cached after.
  const mathRenderer = useMemo(() => createMathRenderer(), [])
  // Turndown and its DOM parser cost about a hundred kilobytes of first-load
  // bundle for an interaction most sessions never perform, so the converter is
  // warmed a moment after mount instead of being imported statically.
  const richPasteRef = useRef<typeof import('@/lib/rich-paste') | null>(null)
  useEffect(() => {
    const t = window.setTimeout(() => {
      void import('@/lib/rich-paste').then((m) => {
        richPasteRef.current = m
      })
    }, 1200)
    return () => window.clearTimeout(t)
  }, [])
  // The cache lives outside React, so the page holds an immutable view of it and
  // swaps that view whenever a formula lands. Depending on the view - rather than
  // on a counter the linter would call unnecessary - is what makes the re-render
  // below actually happen.
  const [mathSvgs, setMathSvgs] = useState<MathSnapshot>(() => mathRenderer.snapshot())
  useEffect(() => {
    setMathSvgs(mathRenderer.snapshot())
    return mathRenderer.subscribe(() => setMathSvgs(mathRenderer.snapshot()))
  }, [mathRenderer])
  useEffect(() => {
    const have = mathRenderer.snapshot()
    for (const b of parsed.blocks) {
      if (b.type === 'math' && have.get(b.tex, b.display) === null) {
        void mathRenderer.warm(b.tex, b.display)
      }
    }
  }, [parsed, mathRenderer])

  // A mermaid fence stays a fence in the author's Markdown; the uploaded PNG is a
  // derived cache keyed by the exact source, so editing the diagram invalidates
  // it and an exported .md still renders on GitHub.
  const [diagramRefs, setDiagramRefs] = useState<DiagramCache>(loadDiagramCache)
  const resolveDiagram = useCallback((code: string) => diagramRefs.get(code) ?? null, [diagramRefs])
  const diagramBusy = useRef(new Set<string>())
  const diagramFailed = useRef(new Set<string>())
  /** Last failure reason per fence, so both views can say what actually went wrong. */
  const diagramErrors = useRef(new Map<string, string>())
  /** Bumped after a failure or a retry; it is the signal behind both mutable refs. */
  const [diagramRevision, setDiagramRevision] = useState(0)
  const [pendingPublish, setPendingPublish] = useState<PublishRequest | null>(null)
  const [urlPreview, setUrlPreview] = useState<{ id: string; mode: string } | null>(null)
  const urlsShown = urlPreview?.id === activeId && urlPreview?.mode === previewMode
  const staticDoc = useMemo(() => urlsShown ? withVisibleUrls(parsed) : parsed, [parsed, urlsShown])
  const onHideUrls = urlsShown ? () => setUrlPreview(null) : undefined
  // Invalidate the originating click even if the author switches away and back
  // during an asynchronous image export or while the dialog is still open.
  const publishVersion = useRef(0)
  useLayoutEffect(() => {
    const version = publishVersion.current
    return () => { publishVersion.current = version + 1 }
  }, [activeId, activeDoc?.content, activeDoc?.contentLoaded, activeDoc?.name, previewMode, motionOpen, theme.id,
    layout.typography, layout.footer, layout.editions, layout.sig.layout, layout.sig.proof, layout.sig.review, layout.picks, cardOptions.ratio, cardOptions.template, cardOptions.background,
    longOptions.template, longOptions.variant, longOptions.width, longOptions.format, urlsShown])

  const showSample = contentReadable && !activeDoc?.content && !deferredContent && !edition.changed
  const sample = useMemo(() => showSample ? parseMarkdown(t('start.example')) : null, [showSample, t])
  const renderThemePreview = useCallback(
    (previewTheme: Theme) => renderDoc(sample ?? parsed, previewTheme, layout.sig, resolveImgSrc, undefined, undefined, layout.typography).html,
    [sample, parsed, layout.sig, layout.typography],
  )

  const rendered = useMemo(
    () =>
      renderDoc(
        parsed,
        theme,
        layout.sig,
        resolveImgSrc,
        (tex, display) => mathSvgs.get(tex, display),
        resolveDiagram,
        layout.typography,
      ),
    [parsed, theme, layout.sig, layout.typography, mathSvgs, resolveDiagram],
  )
  const sampleHtml = useMemo(() => sample ? renderDoc(sample, theme, layout.sig, resolveImgSrc, undefined, undefined, layout.typography).html : null,
    [sample, theme, layout.sig, layout.typography])
  const chooseImport = (kind: ImportKind) => {
    const input = importRef.current
    if (!input) return
    importKindRef.current = kind
    setImportKind(kind)
    input.accept = IMPORT_ACCEPT[kind]
    input.click()
  }
  const materials = useMemo(() => collectMaterials(sourceDoc, resolveDiagram), [sourceDoc, resolveDiagram])
  const extraImages = useMemo(() => {
    const used = new Set(materials.map(m => m.src))
    const refs = new Set<string>()
    for (const text of new Set(layoutTexts({ footer: layout.footer, editions: layout.editions }))) {
      if (!text.includes('![')) continue
      for (const { src } of collectMaterials(parseMarkdown(text))) {
        if (!used.has(src) && isReedLocal(src)) refs.add(src)
      }
    }
    return [...refs]
  }, [materials, layout.editions, layout.footer])

  // The toolbar reads block semantics off the parser's own blocks — the same
  // structure the renderer consumes, so "what the menu says" cannot drift from
  // "what the preview shows".
  const blockInfos = useMemo(() => toBlockInfo(sourceDoc.blocks), [sourceDoc.blocks])

  const toolbarState = useMemo<ToolbarState>(() => {
    const text = activeDoc?.content ?? ''
    if (!viewState) {
      return {
        inline: { bold: false, mark: false, italic: false, strike: false, code: false, link: false },
        block: 'paragraph',
        ordered: false,
        canUndo: false,
        canRedo: false,
        table: null,
      }
    }
    const from = Math.max(0, Math.min(viewState.from, text.length))
    const to = Math.max(from, Math.min(viewState.to, text.length))
    const starts = lineStarts(text)
    const line = lineOfOffset(starts, from)
    const block = blockAtLine(blockInfos, line)
    const range = block ? blockCharRange(text, block, starts) : undefined
    // The table alignment menu reads the delimiter row itself, so it can only
    // ever offer a change on a table the parser actually rendered.
    const table = block?.kind === 'table' ? tableAt(text, from) : null
    return {
      inline: inlineStateAt(text, { from, to }, range),
      block: block?.kind ?? 'paragraph',
      ordered: block?.ordered ?? false,
      canUndo: viewState.undoDepth > 0,
      canRedo: viewState.redoDepth > 0,
      table: table ? { column: table.column, columns: table.columns, align: table.align } : null,
    }
  }, [activeDoc?.content, viewState, blockInfos])

  const { onEditorScroll, onPreviewScroll, onLayoutChange } = useSyncScroll({
    enabled: settings.syncScroll && previewMode === 'wechat' && !edition.changed,
    blocks: sourceDoc.blocks,
    editorRef,
    previewRef,
  })
  // A rewrap or a resize invalidates the *other* pane's anchor: the editor's own
  // position survives being resized, the preview's survives an image arriving
  // late, and each re-anchor keeps whichever one did not move.
  const onEditorLayout = useCallback(() => onLayoutChange('preview'), [onLayoutChange])
  const onPreviewLayout = useCallback(() => onLayoutChange('editor'), [onLayoutChange])

  const updateActive = (patch: Partial<DocRecord>) => {
    setDocs((ds) => ds.map((d) => (d.id === activeId ? updateArticle(d, { layout: d.layout ?? legacyLayout, ...patch }) : d)))
  }

  /**
   * Async uploads finish long after they start. They must not write back the
   * whole article captured at the start: the author may have typed, renamed or
   * switched articles in the meantime. Every upload therefore carries the id
   * of the article that started it and a source span, and the span is folded
   * through each edit made while the request was in flight. If the article or
   * the span is gone, the upload refuses to write and tells the author.
   */
  const docsRef = useRef(docs)
  docsRef.current = docs
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  /**
   * Read the body state at the moment an action runs, not the render it was
   * requested in: the publish check can stay open while the author switches
   * articles, logs out or a fetch fails. The callback is refreshed on every
   * render, so a late click sees the latest hydration / session facts.
   */
  const contentReadinessRef = useRef(contentReadinessFor)
  contentReadinessRef.current = contentReadinessFor
  const blockedBodyReason = (): string | null => {
    const doc = docsRef.current.find((d) => d.id === activeIdRef.current) ?? null
    const readiness = contentReadinessRef.current(doc)
    if (readiness.readable) return null
    return t(readiness.reasonKey ?? 'docs.bodyLoading')
  }
  /** One timer owns the copy confirmation; repeat clicks replace it. */
  const copiedTimerRef = useRef<number | null>(null)
  const clearCopiedTimer = useCallback(() => {
    if (copiedTimerRef.current === null) return
    window.clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = null
  }, [])
  const flashCopied = useCallback(() => {
    clearCopiedTimer()
    setCopied(true)
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null
      setCopied(false)
    }, COPIED_FEEDBACK_MS)
  }, [clearCopiedTimer])
  useEffect(() => () => clearCopiedTimer(), [clearCopiedTimer])
  // A confirmation belongs to the article that was copied, not the next one.
  useEffect(() => {
    clearCopiedTimer()
    setCopied(false)
  }, [activeId, clearCopiedTimer])
  const pendingWrites = useRef<Map<string, { content: string; targets: Map<number, WriteTarget> }>>(
    new Map(),
  )
  const pendingWriteId = useRef(0)

  const syncPendingWrites = useCallback((docId: string, content: string) => {
    const rec = pendingWrites.current.get(docId)
    if (!rec || rec.content === content) return
    for (const target of rec.targets.values()) mapWriteTarget(target, rec.content, content)
    rec.content = content
  }, [])

  // Most edits flow through updateActive, but sync, MCP and merge can replace a
  // body too. Keeping the pending spans current on every render covers both.
  useEffect(() => {
    for (const doc of docs) {
      if (pendingWrites.current.has(doc.id)) syncPendingWrites(doc.id, doc.content)
    }
  }, [docs, syncPendingWrites])

  /** The body as the latest commit has it; the editor reports every change here. */
  const latestContent = (docId: string): string | null =>
    docsRef.current.find((d) => d.id === docId)?.content ?? null

  const trackWrite = (
    docId: string,
    content: string,
    target: WriteTarget | null,
  ): number | null => {
    if (!target) return null
    syncPendingWrites(docId, content)
    let rec = pendingWrites.current.get(docId)
    if (!rec) {
      rec = { content, targets: new Map() }
      pendingWrites.current.set(docId, rec)
    }
    const id = ++pendingWriteId.current
    rec.targets.set(id, target)
    return id
  }

  const dropWrite = (docId: string, id: number) => {
    const rec = pendingWrites.current.get(docId)
    if (!rec) return
    rec.targets.delete(id)
    if (!rec.targets.size) pendingWrites.current.delete(docId)
  }

  const trackImage = (docId: string, alt: string, occurrence: number): number | null => {
    const content = latestContent(docId)
    if (content === null) return null
    return trackWrite(docId, content, captureImageWriteTarget(content, alt, occurrence))
  }

  const trackInsert = (docId: string, at: number | null): number | null => {
    const content = latestContent(docId)
    if (content === null) return null
    const pos = at ?? editorRef.current?.getState()?.to ?? content.length
    return trackWrite(docId, content, captureInsertWriteTarget(content, pos))
  }

  /** Commit an edit to one article on top of its body as it is right now. */
  const commitDocContent = (
    docId: string,
    stateBase: string,
    base: string,
    next: string,
  ): boolean => {
    if (next === base) return true
    if (!docsRef.current.some((d) => d.id === docId)) return false
    const accepted = (d: DocRecord) =>
      d.content === stateBase || d.content === base || d.content === next
    docsRef.current = docsRef.current.map((d) =>
      d.id === docId && accepted(d) ? updateArticle(d, { content: next }) : d,
    )
    setDocs((ds) =>
      ds.map((d) =>
        d.id === docId && accepted(d) ? updateArticle(d, { content: next }) : d,
      ),
    )
    syncPendingWrites(docId, next)
    return true
  }

  /** Write a carousel's frame into the article that started the upload. */
  const changeTrackedRatio = (docId: string, ordinal: number, ratio: CarouselRatio): boolean => {
    const doc = docsRef.current.find((d) => d.id === docId)
    if (!doc) return false
    const base = latestContent(docId) ?? doc.content
    syncPendingWrites(docId, base)
    const next = setCarouselRatio(base, ordinal, ratio)
    if (next === base) return true
    return commitDocContent(docId, doc.content, base, next)
  }

  const writeTrackedImage = (docId: string, id: number, ref: string, label: string): boolean => {
    const doc = docsRef.current.find((d) => d.id === docId)
    if (!doc) {
      dropWrite(docId, id)
      toast.error(t('editor.toast.docGoneDuringUpload', { name: label }))
      return false
    }
    const base = latestContent(docId) ?? doc.content
    syncPendingWrites(docId, base)
    const target = pendingWrites.current.get(docId)?.targets.get(id)
    if (!target || target.kind !== 'image') return false
    const result = applyImageWriteTarget(base, target, ref)
    dropWrite(docId, id)
    if (!result.ok) {
      toast.error(t('editor.toast.locateFailed', { no: label }), {
        description: t('editor.toast.locateFailedDesc'),
      })
      return false
    }
    return commitDocContent(docId, doc.content, base, result.content)
  }

  const writeTrackedInsert = (
    docId: string,
    id: number,
    markdown: string,
    label: string,
  ): boolean => {
    const doc = docsRef.current.find((d) => d.id === docId)
    if (!doc) {
      dropWrite(docId, id)
      toast.error(t('editor.toast.docGoneDuringUpload', { name: label }))
      return false
    }
    const base = latestContent(docId) ?? doc.content
    syncPendingWrites(docId, base)
    const target = pendingWrites.current.get(docId)?.targets.get(id)
    if (!target || target.kind !== 'insert') return false
    const result = applyInsertWriteTarget(base, target, markdown)
    dropWrite(docId, id)
    if (!result.ok) {
      toast.error(t('editor.toast.insertPositionLost', { name: label }))
      return false
    }
    const focused = Boolean(document.activeElement?.closest('.cm-editor'))
    if (activeIdRef.current === docId && focused && editorRef.current?.getState()?.text === base) {
      // Keep the editor's own insert command for the open article: cursor and
      // undo history stay intact. The commit below records the same text if
      // the change listener has not run yet.
      editorRef.current.insertAt(target.pos, markdown)
    }
    return commitDocContent(docId, doc.content, base, result.content)
  }

  /** Tell the author when a late upload landed in an article other than the open one. */
  const placementNote = (docId: string): string | undefined => {
    if (docId === activeIdRef.current) return undefined
    const doc = docsRef.current.find((d) => d.id === docId)
    if (!doc) return undefined
    return t('editor.toast.filledInOtherDoc', {
      name: doc.name || t('common.unnamedDoc'),
    })
  }

  /** Report why an upload target could not be registered. */
  const reportMissingTarget = (docId: string, label: string) => {
    if (!docsRef.current.some((d) => d.id === docId)) {
      toast.error(t('editor.toast.docGoneDuringUpload', { name: label }))
    } else {
      toast.error(t('editor.toast.locateFailed', { no: label }), {
        description: t('editor.toast.locateFailedDesc'),
      })
    }
  }

  /**
   * The article exactly as the author has it now, with the formulas that
   * actually landed.
   *
   * The body is read through the refs rather than the render closure: the
   * "continue with the source" action on a toast can fire seconds after it was
   * shown, and it must hand out what is on screen then, not what was there when
   * the toast appeared. `rendered` is deliberately not reused either - it is
   * built from the deferred body the preview lags a frame behind on.
   */
  const currentArticle = (target: EditionMode = 'wechat') => {
    const doc = docsRef.current.find((d) => d.id === activeIdRef.current)
    const view = publication(doc?.content ?? '', target, doc?.layout ?? legacyLayout)
    return { article: view.doc, view, doc, snapshot: mathRenderer.snapshot() }
  }

  /**
   * How far each diagram fence in this article has got.
   *
   * The counters only knew "something is still rendering"; the check needs to
   * name which fence, and a fence that failed has to stay a blocker instead of
   * dropping out of the count and looking finished.
   */
  const diagramStates = (blocks: readonly Block[]): DiagramState[] => {
    const out: DiagramState[] = []
    for (const b of blocks) {
      if (b.type !== 'code' || !b.code.trim() || !diagramOf(b.lang)) continue
      if (out.some((d) => d.code === b.code)) continue
      const state = diagramRefs.has(b.code) ? 'ready' : diagramFailed.current.has(b.code) ? 'failed' : 'pending'
      out.push({ code: b.code, line: b.line, state, ...(state === 'failed' ? { detail: diagramErrors.current.get(b.code) } : {}) })
    }
    return out
  }

  /** Reactive picture of the fence states; the revision is what re-reads the refs. */
  const viewDiagramStates = diagramStates(parsed.blocks)

  /** Clear parked diagram failures and let the rasterizer run again. */
  const retryDiagrams = () => {
    for (const block of parsed.blocks) {
      if (block.type !== 'code' || !block.code.trim() || !diagramOf(block.lang)) continue
      diagramFailed.current.delete(block.code)
      diagramErrors.current.delete(block.code)
    }
    setDiagramRevision((value) => value + 1)
  }

  /** Retry the MathJax load behind unfinished formulas, the same path publish uses. */
  const retryMath = () => {
    for (const formula of documentFormulas(parsed.blocks)) void mathRenderer.warm(formula.tex, formula.display)
  }

  /** The article's publish state right now, from the source on screen. */
  const buildPreflightReport = (article: Doc, snapshot: MathSnapshot, output?: StaticOutput): PreflightReport => {
    const warnings = output ? [] : renderDoc(article, theme, layout.sig, resolveImgSrc, (tex, display) =>
      snapshot.get(tex, display), resolveDiagram, layout.typography).stats.warnings
    const assets = collectMaterials(article, resolveDiagram)
    return buildPreflight({
      blocks: article.blocks,
      materials: assets,
      // Raster exports can still render a cached original after host failure.
      failedImageSources: output ? undefined : new Set(assets.filter(m => isReedImageUnavailable(m.src)).map(m => m.src)),
      mathStatus: (tex, display) => snapshot.status(tex, display),
      mathEngineUnavailable: snapshot.engineUnavailable(),
      diagrams: diagramStates(article.blocks),
      rendererWarnings: warnings,
      staticOutput: output,
      resolveImage: resolveImgSrc,
      urlsShown,
      sampleSignature: Object.values(layout.sig).some((name) => name.trim() === 'Yoru')
        && (Boolean(output) || theme.signature(layout.sig).includes('Yoru')),
    })
  }

  const copyArticle = async (notices?: PreflightReport) => {
    // The confirmation belongs to a completed clipboard write, never to the
    // click that may still be sitting behind the publish check.
    const docId = activeIdRef.current
    clearCopiedTimer()
    setCopied(false)
    const blocked = blockedBodyReason()
    if (blocked) {
      toast.error(blocked)
      return
    }
    const { article, snapshot } = currentArticle()
    const { html } = renderDoc(article, theme, layout.sig, resolveImgSrc, (tex, display) =>
      snapshot.get(tex, display), resolveDiagram, layout.typography)
    const ok = await copyRichText(cleanHtml(html), plainTextOf(html))
    // Switching articles while the clipboard write was in flight must not
    // paint the new article as copied.
    if (activeIdRef.current !== docId) return
    if (ok) {
      flashCopied()
      if (notices) announceNotices(notices)
    } else {
      clearCopiedTimer()
      setCopied(false)
      toast.error(t('editor.toast.copyFailed'), { description: t('editor.toast.copyFailedFallback') })
    }
  }

  const handleCopy = () => void startPublish('copy')

  const exportHtml = async (kind: 'clean' | 'page', isCurrent: () => boolean, allowUnfinished: boolean, notices?: PreflightReport) => {
    // A download is the last irreversible step here; the placeholder check is
    // therefore repeated even when the caller already looked a moment ago.
    const blocked = blockedBodyReason()
    if (blocked) {
      toast.error(blocked)
      return
    }
    const { safeFilename } = await import('@/lib/import-export')
    if (!isCurrent() || blockedBodyReason()) {
      toast.error(t('preflight.changed'))
      return
    }
    const { article, doc, snapshot } = currentArticle()
    const name = doc?.name || t('io.fallbackArticle')
    const { html } = renderDoc(article, theme, layout.sig, resolveImgSrc, (tex, display) =>
      snapshot.get(tex, display), resolveDiagram, layout.typography)
    const safe = safeFilename(name, t('io.fallbackArticle'), 'html')
    if (kind === 'clean') downloadFile(safe.replace(/\.html$/, `_${t('io.suffixClean')}.html`), cleanHtml(html))
    else downloadFile(safe.replace(/\.html$/, `_${t('io.suffixPage')}.html`), previewPage(html, name))
    toast.success(kind === 'clean' ? t('editor.toast.exportedClean') : t('editor.toast.exportedPage'), {
      description: allowUnfinished ? t('editor.toast.exportedUnfinished') : undefined,
    })
    if (notices) announceNotices(notices)
  }

  /**
   * Say what the check noticed without a modal.
   *
   * A link that gets collected into 参考链接, or an external address this tool
   * cannot read across origins, is not a reason to stop a copy — but it still
   * has to be stated at the last step rather than passed over in silence.
   */
  const announceNotices = (report: PreflightReport) => {
    const notices = [...report.unverifiable, ...report.notes]
    if (!notices.length) return
    const first = notices[0]
    toast.info(t('preflight.notesToast', { n: notices.length }), {
      description: first.text ?? t(first.detailKey, first.detailParams),
    })
  }

  /**
   * The one gate in front of copy, both HTML exports and static images.
   *
   * A finished article goes straight through without a dialog. Anything else
   * puts the article's real state on screen first, because a toast that slides
   * away is how an unfinished formula used to reach the clipboard.
   */
  const startPublish = (kind: PublishAction, index?: number) => {
    if (contentReadable && !activeDoc?.content.trim() && !layout.editions) {
      toast.info(t('start.empty'))
      return
    }
    // Content, not just rendering: a body this browser does not hold must never
    // reach the clipboard or a file, whatever the menus say.
    const blocked = blockedBodyReason()
    if (blocked) {
      toast.error(blocked)
      return
    }
    const target = publishMode(kind)
    const { article, snapshot, doc, view } = currentArticle(target)
    if (view.stale) {
      toast.warning(t('versionTools.reviewFirst', { name: t(`topbar.mode.${target}`) }))
      editEdition(target)
      return
    }
    if (!view.source.trim()) {
      toast.info(t('start.empty'))
      if (view.changed) editEdition(target)
      return
    }
    const version = publishVersion.current
    const image = kind === 'single' || kind === 'cards' || kind === 'long'
    const readOutput = () => kind === 'long' ? longImageViewRef.current?.output() : cardsViewRef.current?.output(index)
    const output = image ? readOutput() ?? undefined : undefined
    if (image && (!output || doc?.content !== deferredContent || output.kind !== kind)) {
      toast.info(t('preflight.changed'))
      return
    }
    const isCurrent = () => version === publishVersion.current && doc?.id === activeIdRef.current
      && (!output || readOutput()?.revision === output.revision)
    const report = buildPreflightReport(article, snapshot, output)
    const request = { kind, index, output, report, isCurrent }
    if (!report.gates) {
      runPublish(request, false, report)
      return
    }
    // A loader that gave up on its own gets another chance before we report a
    // wait; the author asking for the article is the strongest signal to retry.
    // This runs for an unavailable engine too, not just for a slow one: the
    // click is what re-attempts the download.
    for (const f of documentFormulas(article.blocks)) {
      if (snapshot.status(f.tex, f.display) === 'pending') void mathRenderer.warm(f.tex, f.display)
    }
    setPendingPublish(request)
  }

  const runPublish = ({ kind, index, isCurrent }: PublishRequest, allowUnfinished: boolean, notices?: PreflightReport) => {
    if (kind === 'copy') void copyArticle(notices)
    else if (kind === 'long') longImageViewRef.current?.export(isCurrent)
    else if (kind === 'cards' || kind === 'single') cardsViewRef.current?.export(index, isCurrent)
    else void exportHtml(kind, isCurrent, allowUnfinished, notices)
  }

  const closeCurrentCheck = () => {
    setPendingPublish(null)
    const blocked = blockedBodyReason()
    if (blocked || !pendingPublish?.isCurrent()) {
      toast.error(blocked || t('preflight.changed'))
      return false
    }
    return true
  }

  /** Never accept a new failure on the strength of an earlier acknowledgement. */
  const confirmPublish = ({ allowUnfinished }: { allowUnfinished: boolean }) => {
    if (!pendingPublish || !closeCurrentCheck()) return
    const { article, snapshot } = currentArticle(publishMode(pendingPublish.kind))
    const fresh = buildPreflightReport(article, snapshot, pendingPublish.output)
    const reviewed = new Set(pendingPublish.report.items.map((item) => item.id))
    if (fresh.mustFix || (!allowUnfinished && fresh.blockers.length) ||
      [...fresh.blockers, ...fresh.warnings].some((item) => !reviewed.has(item.id))) {
      setPendingPublish({ ...pendingPublish, report: fresh })
      return
    }
    runPublish(pendingPublish, allowUnfinished && fresh.blockers.length > 0)
  }

  /**
   * Take the author to a line in the editor. On a phone the editor can be the
   * hidden pane, so locating the line without showing that pane looks like the
   * button did nothing.
   */
  const jumpToEditorLine = useCallback((line: number) => {
    editorRef.current?.jumpToLine(line)
    if (phone) setPane('editor')
  }, [phone])

  const publishMode = (kind: PublishAction): EditionMode =>
    kind === 'long' ? 'long' : kind === 'cards' || kind === 'single' ? 'cards' : 'wechat'
  const editEdition = (target: EditionMode, line?: number) => {
    setPickBlock(null)
    setEditing({ id: activeId, mode: target, line })
  }
  const showSide = (tab: SidePanelTab) => {
    setSideTab(tab)
    if (phone) setPane('side')
    else if (medium) setSideDrawerOpen(true)
    else setPanelOpen(true)
  }
  const showFooter = () => {
    if (previewMode !== 'wechat') changePreviewMode('wechat')
    showSide('theme')
    requestAnimationFrame(() => {
      const group = document.querySelector<HTMLDetailsElement>('[data-brand-footer]')
      if (group) { group.open = true; group.scrollIntoView({ block: 'nearest' }) }
    })
  }
  const jumpToLocation = (location: PreflightLocation) => {
    if (!pendingPublish || !closeCurrentCheck()) return
    const target = publishMode(pendingPublish.kind)
    if (location.line !== undefined) {
      const view = publication(activeDoc?.content ?? '', target, layout)
      if (location.line >= view.footerLine) {
        if (location.panel === 'materials' && extraImages.length) showSide('materials')
        else showFooter()
        return
      }
      const mapped = editionSourceLine(activeDoc?.content ?? '', target, layout.editions, location.line)
      if (mapped === undefined || (view.changed && location.panel !== 'materials')) {
        if (location.panel === 'materials' && extraImages.length) showSide('materials')
        else editEdition(target, location.line)
        return
      }
      jumpToEditorLine(mapped)
    }
    if (location.panel) {
      setSideTab(location.panel)
      if (phone) setPane('side')
      else if (medium) setSideDrawerOpen(true)
      else setPanelOpen(true)
      requestAnimationFrame(() => {
        const field = location.panel === 'titles'
          ? document.querySelector<HTMLElement>('[role="tabpanel"][data-state="active"] input.ya-input')
          : Array.from(document.querySelectorAll<HTMLElement>('[data-material-jump]'))
            .find((item) => item.dataset.materialJump === location.figure)
        field?.focus({ preventScroll: true })
        field?.scrollIntoView({ block: 'center' })
      })
    }
  }

  const handleExport = (kind: 'clean' | 'page' | 'markdown' | 'bundle' | 'reed' | 'reed-all') => {
    if (kind === 'reed-all') {
      void hydrateAllForExport().then(result => {
        if (result.ok) setPackDocs(result.docs.map(doc => ({ ...doc, layout: doc.layout ?? legacyLayout })))
        else toast.error(t('editor.toast.bundleFailed'), { description: result.message })
      })
      return
    }
    // Copying or exporting the placeholder would hand the author an empty
    // article. The bundle path has its own check in hydrateAllForExport.
    if (kind !== 'bundle') {
      const blocked = blockedBodyReason()
      if (blocked) {
        toast.error(blocked)
        return
      }
    }
    if (kind === 'reed') {
      const doc = docsRef.current.find(d => d.id === activeIdRef.current)
      if (doc) setPackDocs([{ ...doc, layout: doc.layout ?? legacyLayout }])
      return
    }
    if (kind === 'markdown') {
      const doc = docsRef.current.find((d) => d.id === activeIdRef.current)
      const name = doc?.name || t('io.fallbackArticle')
      const content = doc?.content ?? ''
      void (async () => {
        const { toMarkdownFile } = await import('@/lib/import-export')
        const f = toMarkdownFile(name, content)
        downloadFile(f.filename, f.content, f.mime)
        toast.success(t('editor.toast.exportedMarkdown'), { description: t('editor.toast.exportedMarkdownDesc') })
      })()
      return
    }
    if (kind === 'bundle') {
      // The list holds metadata only, so most articles' bodies are not in
      // memory. Fetch every missing one first — a backup that silently
      // contained empty articles would be worse than no backup at all.
      void (async () => {
        const [res, { bundleFilename, toBundle }] = await Promise.all([
          hydrateAllForExport(),
          import('@/lib/import-export'),
        ])
        if (!res.ok) {
          toast.error(t('editor.toast.bundleFailed'), { description: res.message, duration: 9000 })
          return
        }
        downloadFile(bundleFilename(res.docs.length), toBundle(res.docs, settings), 'application/json')
        toast.success(t('editor.toast.bundleDone', { n: res.docs.length }), { description: t('editor.toast.bundleDoneDesc') })
      })()
      return
    }
    startPublish(kind)
  }

  // Low local storage must not turn a successful upload into a failure.
  const rememberUpload = async (key: string, original: Blob, rendered: Blob) => {
    const ref = 'img:' + key
    try {
      await saveReedImage(ref, original, rendered)
    } catch {
      toast.warning(t('reed.imageCache'))
    }
    return ref
  }

  /** Upload the images a Word document carried and fill them back into the placeholders. */
  const importDocx = async (file: File) => {
    const [{ htmlToDialect }, { docxToDocxImport, safeFilename }] = await Promise.all([
      import('@/lib/rich-paste'),
      import('@/lib/import-export'),
    ])
    const imported = await docxToDocxImport(await file.arrayBuffer(), htmlToDialect)
    let markdown = imported.markdown
    if (imported.images.length) {
      const refs = await Promise.all(
        imported.images.map(async (img) => {
          try {
            const encoded = img.dataUri.split(',')[1] || ''
            const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
            const blob = new Blob([bytes], { type: img.contentType })
            const res = await uploadMutation.mutateAsync({
              name: `docx-${Date.now()}.png`,
              contentBase64: encoded,
              contentType: img.contentType,
            })
            return rememberUpload(res.key, blob, blob)
          } catch {
            return null
          }
        }),
      )
      markdown = (await import('@/lib/rich-paste')).fillImageSlots(markdown, refs.map((r) => r ?? ''))
      const failed = refs.filter((r) => r === null).length
      if (failed) toast.warning(t('editor.toast.docxImagesFailed', { n: failed }))
    }
    const doc = createDoc()
    doc.autoName = false
    doc.name = safeFilename(file.name.replace(/\.[^.]+$/, ''), t('io.importFallback'), '') || t('io.importFallback')
    doc.content = markdown
    setDocs((ds) => [doc, ...ds])
    setActiveId(doc.id)
    toast.success(t('editor.toast.imported', { name: doc.name }), {
      description: imported.images.length ? t('editor.toast.importedImages', { n: imported.images.length }) : undefined,
    })
  }

  /**
   * The account half of a bundle import, reported on its own.
   *
   * The local count was already toasted when the articles appeared in the
   * library; these messages only ever describe what reached the server, so a
   * successful local import can never read like a successful sync.
   */
  function reportBundleCloud(cloud: BundleCloudResult) {
    if (cloud.status === 'signed-out') {
      toast.info(t('editor.toast.bundleCloudSignedOut'))
      return
    }
    if (cloud.status === 'not-ready') {
      toast.warning(t('editor.toast.bundleCloudNotReady'))
      return
    }
    const done = cloud.imported + cloud.existing
    if (cloud.failed > 0) {
      toast.warning(t('editor.toast.bundleCloudPartial', { ok: done, failed: cloud.failed }), {
        description: t('editor.toast.bundleCloudPartialDesc'),
        duration: 9000,
        action: cloud.failedIds.length
          ? { label: t('common.retry'), onClick: () => void retryBundleCloud(cloud.failedIds) }
          : undefined,
      })
      return
    }
    if (cloud.conflicts > 0) {
      toast.warning(t('editor.toast.bundleCloudConflict', { n: cloud.conflicts }), {
        description: t('editor.toast.bundleCloudConflictDesc'),
        duration: 9000,
      })
      return
    }
    if (cloud.imported === 0) {
      toast.info(t('editor.toast.bundleCloudAlreadyThere', { n: cloud.existing }))
      return
    }
    toast.success(t('editor.toast.bundleCloudDone', { n: cloud.imported }), {
      description: cloud.existing
        ? t('editor.toast.bundleCloudExisting', { n: cloud.existing })
        : undefined,
    })
  }

  /** Re-send only the ids an earlier import could not confirm. */
  async function retryBundleCloud(ids: string[]) {
    const cloud = await retryBundleImport(ids)
    if (cloud.status === 'signed-out' || cloud.status === 'not-ready' || cloud.failed > 0 || cloud.conflicts > 0) {
      reportBundleCloud(cloud)
      return
    }
    toast.success(t('editor.toast.bundleRetryDone', { n: cloud.imported + cloud.existing }))
  }

  const handleImportFile = async (file: File, kind: ImportKind) => {
    setImporting(true)
    try {
      if (kind === 'reed') {
        const { importReed } = await import('@/lib/reed-package')
        const result = await importReed(file)
        const copies = result.docs.map(source => {
          const doc = createDoc()
          const restored = readLayout(source.layout) ?? doc.layout!
          // Imported diagrams are source text. Never rasterize and send them to
          // the public image host just because an archive was opened or reloaded.
          const layout = { ...restored, manualDiagrams: true }
          return { ...doc, name: source.name, content: source.content, layout, autoName: false }
        })
        setDocs(current => [...copies, ...current])
        setActiveId(copies[0].id)
        showPackageReceipt('imported', copies.length, result)
        return
      }
      if (kind === 'docx') {
        await importDocx(file)
        return
      }
      const { MAX_BUNDLE_BYTES, parseBundle, parseMarkdownFile } = await import('@/lib/import-export')
      if (kind === 'bundle' && file.size > MAX_BUNDLE_BYTES) {
        toast.error(t('editor.toast.bundleUnreadable'), {
          description: t('io.reason.tooLarge', {
            mb: Math.floor(MAX_BUNDLE_BYTES / 1024 / 1024),
          }),
          duration: 9000,
        })
        return
      }
      const text = await file.text()
      if (kind === 'markdown') {
        const parsedFile = parseMarkdownFile(text, file.name)
        const doc = createDoc()
        doc.autoName = false
        doc.name = parsedFile.name
        doc.content = parsedFile.content
        setDocs((ds) => [doc, ...ds])
        setActiveId(doc.id)
        toast.success(t('editor.toast.imported', { name: doc.name }))
        return
      }
      const result = parseBundle(text)
      if (!result.ok) {
        toast.error(t('editor.toast.bundleUnreadable'), { description: result.reason, duration: 9000 })
        return
      }
      // Ids are kept as they are: an existing article always wins and is never
      // uploaded again. The truly new ids then go to the account through the
      // insert-only import batches once the login merge has completed; the local
      // result is toasted here and the cloud result separately below it.
      const importedLayout = result.settings ? previousLayout(result.settings) : newLayout(settings)
      const receipt = await importBundle(result.docs.map(doc => ({ ...doc, layout: doc.layout ?? importedLayout })))
      toast.success(t('editor.toast.importedCount', { n: receipt.added }), {
        description: receipt.skipped
          ? t('editor.toast.importedSkipped', { n: receipt.skipped })
          : undefined,
      })
      reportBundleCloud(receipt.cloud)
    } catch (e) {
      toast.error(t('editor.toast.importFailed'), {
        description: e instanceof ReedError ? t(`reed.${e.code}`) : e instanceof Error ? e.message : t('editor.toast.importUnknown'),
      })
    } finally {
      setImporting(false)
    }
  }

  /** Upload one file, optionally auto-cropping to a carousel frame first. */
  const uploadOne = async (
    file: File,
    ratio?: CarouselRatio,
    size: UploadSizeChoice = 'auto',
  ): Promise<{ ref: string; saved: string | null }> => {
    const payload = ratio ? await cropToRatio(file, ratio) : null
    // A loose image is the one that needs shrinking: a 12MP phone photo used to go
    // up at full size for an article that is at most 677px wide. The picked size
    // only drives this path; a cropped image was already re-encoded at its frame's
    // resolution and must not take a second lossy pass.
    const loose = payload ? null : await prepareForUpload(file, size)
    const blob = payload ? payload.blob : loose!.blob
    const mime = payload ? payload.mime : loose!.mime
    const contentBase64 = await blobToBase64(blob)
    const uploadName = filenameForMime(file.name.replace(/[^\w.一-鿿-]+/g, '_'), mime)
    const res = await uploadMutation.mutateAsync({ name: uploadName, contentBase64, contentType: mime })
    const saved =
      loose && !loose.untouched
        ? `${formatBytes(loose.sourceBytes)} → ${formatBytes(loose.bytes)}${loose.grew ? t('editor.compressedLarger') : ''}`
        : null
    return { ref: await rememberUpload(res.key, file, blob), saved }
  }

  /** Upload an already-cropped blob produced by the manual cropper. */
  const uploadBlob = async (blob: Blob, mime: string, originalName: string, original: Blob = blob) => {
    const contentBase64 = await blobToBase64(blob)
    const res = await uploadMutation.mutateAsync({
      name: filenameForMime(originalName, mime),
      contentBase64,
      contentType: mime,
    })
    return rememberUpload(res.key, original, blob)
  }

  // Reached through a ref so the diagram pass below can depend on the document
  // alone. Depending on uploadBlob directly would re-run that effect on every
  // render and keep resetting its debounce.
  const uploadDiagram = useRef<(blob: Blob) => Promise<string>>(() =>
    Promise.reject(new Error('not ready')),
  )
  useEffect(() => {
    uploadDiagram.current = (blob) =>
      uploadBlob(blob, 'image/png', `diagram-${Date.now().toString(36)}.png`)
  })

  /**
   * Rasterize every mermaid fence that has no PNG yet, then upload it.
   *
   * A diagram that cannot be built - bad syntax, no account, no network - leaves
   * the fence rendering as source code, which is the useful thing to show. The
   * source is parked after one failure instead of being retried, because the next
   * keystroke would fail identically and toast identically.
   */
  useEffect(() => {
    if (layout.manualDiagrams) return
    // A set: the same diagram pasted twice must not be uploaded twice.
    const wanted = new Set<string>()
    for (const b of parsed.blocks) {
      // A fence the author has just opened holds no diagram yet; rasterizing it
      // would only produce a syntax error.
      if (b.type === 'code' && b.code.trim() && diagramOf(b.lang)) wanted.add(b.code)
    }
    if (!wanted.size) return
    const todo = [...wanted].filter(
      (code) =>
        !diagramRefs.has(code) && !diagramBusy.current.has(code) && !diagramFailed.current.has(code),
    )
    if (!todo.length) return

    const park = (code: string, title: string, e: unknown) => {
      diagramFailed.current.add(code)
      const message = e instanceof Error ? e.message.slice(0, 140) : String(e)
      diagramErrors.current.set(code, message || title)
      setDiagramRevision((value) => value + 1)
      toast.error(title, {
        description: e instanceof Error ? e.message.slice(0, 140) : String(e),
        duration: 8000,
      })
    }
    const rasterize = async (code: string) => {
      diagramBusy.current.add(code)
      try {
        const png = await renderDiagramPng(code)
        try {
          const ref = await uploadDiagram.current(png.blob)
          diagramErrors.current.delete(code)
          setDiagramRefs((prev) => {
            const next = new Map(prev)
            rememberDiagram(next, code, ref)
            saveDiagramCache(next)
            return next
          })
        } catch (e) {
          park(code, t('editor.diagram.uploadFailed'), e)
        }
      } catch (e) {
        park(code, t('editor.diagram.syntaxError'), e)
      } finally {
        diagramBusy.current.delete(code)
      }
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        for (const code of todo) {
          if (!diagramBusy.current.has(code)) await rasterize(code)
        }
      })()
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [parsed, diagramRefs, diagramRevision, layout.manualDiagrams, t])

  /**
   * Tell the owner their previous upload is now unreferenced.
   *
   * Uploading always mints a fresh key, so a re-crop leaves the old object in R2
   * with nothing pointing at it. We deliberately do not delete it here: another
   * device may hold a local (unsynced) draft that still references it, and the
   * server cannot see those. The materials page can, so point there.
   */
  const announceReplacedImage = () => {
    toast.info(t('editor.toast.oldUnreferenced'), {
      description: t('editor.toast.oldUnreferencedDesc'),
      duration: 8000,
      action: { label: t('editor.toast.oldUnreferencedAction'), onClick: () => navigate('/materials') },
    })
  }

  /**
   * Loose images: editor drops, pastes and the toolbar insert them where they
   * started. A sidebar row is different — it names one exact image slot, so it
   * fills that slot wherever the cursor happens to be.
   */
  const uploadLoose = async (files: File[], ratio?: CarouselRatio | null, task?: FrameTask | null) => {
    const docId = task?.docId ?? activeIdRef.current
    const item = task?.item
    const recrop = Boolean(item && task.replacedKey)
    // Capture every drop point before the first request. Registering the next
    // one after an earlier image has landed would point at the old offset and
    // put a multi-file drop in reverse order; pre-captured positions are folded
    // through each insertion instead.
    const planned = files.map((file) => {
      if (!/^image\//.test(file.type)) return { file, image: false, targetId: null }
      return {
        file,
        image: true,
        targetId: item
          ? trackImage(docId, item.alt, item.occurrence)
          : trackInsert(docId, task?.at ?? null),
      }
    })
    for (const { file, image, targetId } of planned) {
      if (!image) {
        toast.error(t('editor.toast.notImage', { name: file.name }))
        continue
      }
      setUploadingKey(`drop-${file.name}`)
      const label = item ? item.no : file.name
      if (targetId === null) {
        reportMissingTarget(docId, label)
        setUploadingKey(null)
        continue
      }
      try {
        const { ref, saved } = await uploadOne(file, ratio ?? undefined, task?.uploadSize)
        if (item) {
          // Write into the clicked slot: a placeholder stops being one, and a
          // replaced image keeps its alt and position. Never insert a second
          // image at the cursor for a row the author explicitly targeted.
          if (writeTrackedImage(docId, targetId, ref, item.no)) {
            if (recrop) {
              // Re-crop of a standalone image via the ratio picker: replace in place.
              toast.success(t('editor.toast.replaced', { no: item.no }))
              announceReplacedImage()
            } else {
              toast.success(t('editor.toast.slotFilled', { no: item.no }), {
                description: placementNote(docId) ?? saved ?? undefined,
              })
            }
          }
          continue
        }
        const alt = file.name.replace(/\.[^.]+$/, '')
        if (writeTrackedInsert(docId, targetId, `![${alt}](${ref})`, file.name)) {
          toast.success(
            files.length > 1
              ? t('editor.toast.imageFileInserted', { name: file.name })
              : t('editor.toast.imageInserted'),
            { description: placementNote(docId) ?? saved ?? undefined },
          )
        }
      } catch (e) {
        dropWrite(docId, targetId)
        toast.error(t('editor.toast.uploadFailed', { name: file.name }), {
          description: e instanceof Error ? e.message : t('editor.toast.uploadRetry'),
        })
      } finally {
        setUploadingKey(null)
      }
    }
  }

  /** Clear one carousel slide back to a placeholder, keeping the slide line. */
  const clearImage = (item: MaterialItem) => {
    if (!activeDoc) return
    const next = clearImageSrc(activeDoc.content, item.alt, item.occurrence)
    if (next === activeDoc.content) {
      toast.error(t('editor.toast.locateFailed', { no: item.no }), { description: t('editor.toast.locateManual') })
      return
    }
    updateActive({ content: next })
    toast.success(t('editor.toast.cleared', { no: item.no }))
  }

  /** Remove a standalone image line entirely. */
  const removeImage = (item: MaterialItem) => {
    if (!activeDoc) return
    const next = removeImageLine(activeDoc.content, item.alt, item.occurrence)
    if (next === activeDoc.content) {
      toast.error(t('editor.toast.locateFailed', { no: item.no }), { description: t('editor.toast.locateManual') })
      return
    }
    updateActive({ content: next })
    toast.success(t('editor.toast.removed', { no: item.no }))
  }

  /**
   * Change the frame of a whole carousel. Existing images keep their old frame,
   * so they are flagged for re-upload rather than pretending they still fit.
   */
  const changeCarouselRatio = (ordinal: number, ratio: CarouselRatio) => {
    if (!activeDoc) return
    updateActive({ content: setCarouselRatio(activeDoc.content, ordinal, ratio) })
    const stale = materials.filter((m) => m.carouselOrdinal === ordinal && m.hasSrc && m.ratio !== ratio)
    if (stale.length) {
      toast.info(t('editor.toast.ratioChanged', { n: ordinal, ratio }), {
        description: t('editor.toast.ratioChangedStale', { n: stale.length }),
      })
    } else {
      toast.success(t('editor.toast.ratioChanged', { n: ordinal, ratio }))
    }
  }

  /**
   * Re-crop an image that is already uploaded. The stored image is fetched back
   * and re-uploaded under a new key, so the old one can be cleaned up later.
   */
  // A restored file shares the same image across the draft, edition anchors,
  // covers and brand footer. Publish it once, then change only those destinations.
  const publishLayoutImage = async (src: string) => {
    if (!activeDoc || !window.confirm(t('reed.public'))) return
    const docId = activeId
    setUploadingKey(src)
    try {
      const [{ rewriteImageDestinations, rewriteLayoutImages }, image] = await Promise.all([
        import('@/lib/reed-document'), readReedImage(src),
      ])
      if (!image) throw new Error(t('reed.previewMissing'))
      const ref = await uploadBlob(image.rendered, image.rendered.type, 'image', image.original)
      const live = docsRef.current.find(d => d.id === docId && d.contentLoaded !== false)
      if (!live) return reportMissingTarget(docId, src)
      const mapping = new Map([[src, ref]])
      const content = rewriteImageDestinations(live.content, mapping)
      const layout = rewriteLayoutImages(live.layout ?? legacyLayout, mapping)
      if (content === live.content && sameLayout(layout, live.layout)) return reportMissingTarget(docId, src)
      setDocs(ds => ds.map(d => d.id === docId && d.content === live.content && sameLayout(d.layout, live.layout)
        ? updateArticle(d, { content, layout }) : d))
      toast.success(t('reed.uploaded'))
    } catch (error) {
      toast.error(t('editor.toast.uploadFailedPlain'), {
        description: error instanceof Error ? error.message : t('editor.toast.uploadRetry'),
      })
    } finally { setUploadingKey(null) }
  }

  const publishCachedImage = async (item: MaterialItem) => {
    if (layoutTexts(layout).some(text => text.includes(item.src))) return publishLayoutImage(item.src)
    if (!activeDoc || !window.confirm(t('reed.public'))) return
    const docId = activeId
    const id = trackImage(docId, item.alt, item.occurrence)
    if (id === null) return reportMissingTarget(docId, item.no)
    setUploadingKey(item.no + '-' + item.alt)
    try {
      const image = await readReedImage(item.src)
      if (!image) throw new Error(t('reed.previewMissing'))
      const ref = await uploadBlob(image.rendered, image.rendered.type, 'image', image.original)
      if (writeTrackedImage(docId, id, ref, item.no)) toast.success(t('reed.uploaded'))
    } catch (error) {
      dropWrite(docId, id)
      toast.error(t('editor.toast.uploadFailedPlain'), {
        description: error instanceof Error ? error.message : t('editor.toast.uploadRetry'),
      })
    } finally {
      setUploadingKey(null)
    }
  }

  const recropImage = async (item: MaterialItem) => {
    if (!activeDoc) return
    const key = item.src.startsWith('img:') ? item.src.slice(4) : ''
    if (!key && !isReedLocal(item.src)) {
      toast.error(t('editor.toast.notOwnImage'))
      return
    }
    setUploadingKey(`${item.no}-${item.alt}`)
    try {
      const cached = await readReedImage(item.src).catch(() => undefined)
      if (!cached && !key) throw new Error(t('reed.previewMissing'))
      const file = cached
        ? new File([cached.original], item.alt || 'image', { type: cached.original.type })
        : await fileFromImageUrl(`${window.location.origin}/api/img/${key}`, item.alt || 'image')
      // Hand it to the same manual cropper, which keeps the carousel ratio.
      // Remember the old key so the owner can be told the previous copy is now
      // unused; uploading always mints a new key, so the old object stays behind.
      setFrameTask({
        files: [file],
        docId: activeId,
        item,
        // Both multi-image kinds have one frame contract for every image. A
        // standalone image remains free-form.
        mode: item.kind === '单图' ? 'loose' : 'carousel',
        locked: item.kind === '单图' ? undefined : item.ratio,
        ratio: item.kind === '单图' ? undefined : item.ratio,
        replacedKey: key,
      })
      setManualOpen(true)
    } catch (e) {
      toast.error(t('editor.toast.fetchOriginalFailed'), { description: e instanceof Error ? e.message : t('editor.toast.uploadRetry') })
    } finally {
      setUploadingKey(null)
    }
  }

  /** Result of the manual cropper: a blob instead of the original file. */
  const uploadCroppedBlob = async (blob: Blob, mime: string, task: FrameTask) => {
    const file = task.files[0]
    if (!file) return
    const docId = task.docId
    const label = task.item?.no ?? file.name
    const isRecrop = Boolean(task.item && task.replacedKey)
    setUploadingKey(task.item ? `${task.item.no}-${task.item.alt}` : `drop-${file.name}`)
    // The frame change is part of the same upload: write it first, on top of the
    // latest body, and then register the slot against that version.
    if (task.mode === 'carousel' && task.item && task.ratio && task.item.ratio !== task.ratio) {
      changeTrackedRatio(docId, task.item.carouselOrdinal!, task.ratio)
    }
    // A sidebar row names its slot, so a hand crop lands there too. Drops and
    // pastes have no slot and still go to the point they started at.
    const targetId = task.item
      ? trackImage(docId, task.item.alt, task.item.occurrence)
      : trackInsert(docId, task.at ?? null)
    if (targetId === null) {
      reportMissingTarget(docId, label)
      setUploadingKey(null)
      return
    }
    try {
      // A local recrop does not grant permission to publish the image.
      const local = task.item && isReedLocal(task.item.src)
      const ref = local ? 'reed-local:' + uid() : await uploadBlob(blob, mime, file.name, file)
      if (local) await saveReedImage(ref, file, blob)
      if (task.mode === 'carousel' && task.item) {
        if (writeTrackedImage(docId, targetId, ref, label)) {
          toast.success(t('editor.toast.croppedFilled', { label }))
          if (isRecrop) announceReplacedImage()
        }
      } else if (task.item) {
        if (writeTrackedImage(docId, targetId, ref, task.item.no)) {
          if (isRecrop) {
            toast.success(t('editor.toast.replaced', { no: task.item.no }))
            announceReplacedImage()
          } else {
            toast.success(t('editor.toast.croppedFilled', { label }), {
              description: placementNote(docId),
            })
          }
        }
      } else {
        const alt = file.name.replace(/\.[^.]+$/, '')
        if (writeTrackedInsert(docId, targetId, `![${alt}](${ref})`, label)) {
          toast.success(t('editor.toast.croppedInserted'), {
            description: placementNote(docId),
          })
        }
      }
    } catch (e) {
      dropWrite(docId, targetId)
      toast.error(t('editor.toast.uploadFailedPlain'), { description: e instanceof Error ? e.message : t('editor.toast.uploadRetry') })
    } finally {
      setUploadingKey(null)
    }
  }

  /**
   * Fill consecutive slots of one multi-image block (carousel or gallery).
   *
   * Both kinds address their images by occurrence, so the filling logic is
   * shared. What differs is where the frame ratio lives: a carousel's is chosen
   * in the side panel and written back into its opener, a gallery's is written in
   * its fence line by hand — so only a carousel has an ordinal, and only a
   * carousel needs the source rewritten here.
   */
  const uploadToGroup = async (
    files: File[],
    item: MaterialItem,
    ratio: CarouselRatio,
    docId: string,
  ) => {
    const doc = docsRef.current.find((d) => d.id === docId)
    if (!doc) {
      toast.error(t('editor.toast.docGoneDuringUpload', { name: item.no }))
      return
    }
    if (item.carouselOrdinal && item.ratio !== ratio) {
      changeTrackedRatio(docId, item.carouselOrdinal, ratio)
    }
    const source = latestContent(docId) ?? doc.content
    const sourceMaterials = collectMaterials(parseMarkdown(source))
    const where = item.kind === '画廊' ? t('editor.toast.slotWhereGallery') : t('editor.toast.slotWhereCarousel')
    // Capture every slot before the first request. Later edits shift occurrence
    // numbers and can insert same-caption lookalikes; the captured spans are
    // folded through those edits one by one instead of being looked up again.
    const planned = files.map((file, i) => {
      const occurrence = item.occurrence + i
      const slot = sourceMaterials.find((m) => m.occurrence === occurrence)
      const sameGroup =
        slot?.kind === item.kind &&
        (item.carouselOrdinal ? slot.carouselOrdinal === item.carouselOrdinal : slot.line === item.line)
      if (!slot || !sameGroup) return { file, slot: null, targetId: null }
      return { file, slot, targetId: trackImage(docId, slot.alt, occurrence) }
    })
    let okCount = 0
    for (const { file, slot, targetId } of planned) {
      if (!slot) {
        toast.warning(t('editor.toast.slotMissed', { name: file.name }), {
          description: t('editor.toast.slotMissedDesc', { where }),
        })
        continue
      }
      if (targetId === null) {
        reportMissingTarget(docId, slot.no)
        continue
      }
      setUploadingKey(`${item.no}-${item.alt}`)
      try {
        const { ref } = await uploadOne(file, ratio)
        if (writeTrackedImage(docId, targetId, ref, slot.no)) okCount++
      } catch (e) {
        dropWrite(docId, targetId)
        toast.error(t('editor.toast.uploadFailed', { name: file.name }), {
          description: e instanceof Error ? e.message : t('editor.toast.uploadRetry'),
        })
      } finally {
        setUploadingKey(null)
      }
      if (!docsRef.current.some((d) => d.id === docId)) break
    }
    // Only claim success for slides that actually uploaded; every failure has
    // already raised its own error toast, so an all-failed batch stays quiet
    // instead of congratulating itself.
    if (files.length > 1) {
      if (okCount > 0) {
        toast.success(
          okCount === files.length
            ? t('editor.toast.batchCroppedAll', { n: okCount, ratio })
            : t('editor.toast.batchCroppedPart', { ok: okCount, total: files.length, ratio }),
          { description: placementNote(docId) ?? t('editor.toast.batchCroppedDesc') },
        )
      }
    } else if (okCount > 0) {
      toast.success(t('editor.toast.slotCropped', { no: item.no, ratio }), {
        description: placementNote(docId),
      })
    }
  }

  /**
   * Images that arrived through the editor itself: a clipboard paste or a drop.
   * Distinct from startUpload, which comes from a sidebar slot that already knows
   * which image it is filling.
   */
  const handleEditorFiles = (files: File[], at: number | null) => {
    const images = files.filter((f) => /^image\//.test(f.type))
    if (images.length < files.length) {
      const bad = files.find((f) => !/^image\//.test(f.type))!
      toast.error(t('editor.toast.notImage', { name: bad.name }))
    }
    if (!images.length) return
    setFrameTask({ files: images, docId: activeId, mode: 'loose', at })
  }

  /**
   * Clipboard HTML from Word / Feishu / Notion. Returning false hands the event
   * back to CodeMirror, which pastes the plain text - the right outcome when the
   * clipboard already holds Markdown or ordinary prose, and also the fallback for
   * the first instants of a session before the converter module has loaded.
   */
  const handleHtml = (html: string, plain: string): boolean => {
    const rp = richPasteRef.current
    const pastePlain = () => {
      const state = editorRef.current?.getState()
      if (!state || rp?.isMostlyCode(plain) || rp?.looksLikeMarkdown(plain)) return false
      const kept = keepParagraphs(plain, state.text.slice(0, state.from))
      if (!kept) return false
      const paste = (text: string) => {
        const end = state.from + text.length
        const doc = state.text.slice(0, state.from) + text + state.text.slice(state.to)
        editorRef.current?.applyEdit({ doc, from: end, to: end })
        return doc
      }
      const applied = paste(kept)
      toast(t('paste.paragraphs'), {
        id: 'plain-paste', duration: 6500,
        action: { label: t('paste.original'), onClick: () => {
          if (activeIdRef.current === activeId && editorRef.current?.getState()?.text === applied) {
            paste(plain.replace(/\r\n?/g, '\n'))
          } else toast.info(t('paste.changed'))
        } },
      })
      return true
    }
    if (!rp || !html) return pastePlain()
    const d = rp.classifyPaste(html, plain)
    if (d.kind === 'image-placeholder') {
      // Claim the event: inserting "[Image #1]" into the article helps nobody.
      toast.error(t('editor.toast.noImageFromClipboard'), { description: d.reason, duration: 9000 })
      return true
    }
    if (d.kind === 'ide-code' || d.kind === 'code-block') {
      editorRef.current?.insertAt(null, '```' + d.lang + '\n' + plain.replace(/\s+$/, '') + '\n```')
      toast.success(t('editor.toast.insertedCode'), { description: d.reason })
      return true
    }
    if (!d.convert) return d.kind === 'plain-text' && pastePlain()
    const md = rp.htmlToDialect(html)
    if (!md.trim()) return false
    editorRef.current?.insertAt(null, md)
    toast.success(t('editor.toast.converted'), {
      description: t('editor.toast.convertedDesc'),
    })
    return true
  }

  /** Entry point from the sidebar: decide whether a ratio has to be chosen first. */
  const startUpload = (files: File[], item: MaterialItem) => {
    const bad = files.find((f) => !/^image\//.test(f.type))
    if (bad) {
      toast.error(t('editor.toast.notImageShort', { name: bad.name }))
      return
    }
    const docId = activeId
    if (item.kind === '单图') {
      // One sidebar row is one slot. Limit the task before either crop dialog,
      // so manual crops and original / auto-cropped uploads handle extras alike.
      if (files.length > 1) {
        toast.warning(t('editor.toast.slotSingleExtra', { n: files.length - 1 }), {
          description: t('editor.toast.slotSingleExtraDesc'),
        })
      }
      setFrameTask({
        files: files.slice(0, 1),
        docId,
        item,
        mode: 'loose',
        at: editorRef.current?.getState()?.to ?? null,
      })
      return
    }
    if (item.kind === '画廊') {
      // A gallery's frame is written in its fence line, so there is nothing to
      // pick here — lock the ratio and leave only how to frame the shot. Without
      // the crop the cells keep their own shapes and the grid rows go ragged.
      setFrameTask({ files, docId, item, mode: 'carousel', locked: item.ratio })
      return
    }
    // Carousel slides always get the dialog. When the carousel ratio is already
    // fixed the picker locks it, so the choice left is how to frame the shot -
    // auto centre-crop or manual. Uploading straight through would silently skip
    // cropping and break the uniform frame.
    const carouselHasImage = materials.some((m) => m.carouselOrdinal === item.carouselOrdinal && m.hasSrc)
    setFrameTask({
      files,
      docId,
      item,
      mode: 'carousel',
      locked: carouselHasImage ? item.ratio : undefined,
    })
  }

  /** Character range of the block around a position, for scoping inline scans. */
  const rangeAt = (text: string, pos: number) => {
    const starts = lineStarts(text)
    const block = blockAtLine(blockInfos, lineOfOffset(starts, pos))
    return block ? blockCharRange(text, block, starts) : undefined
  }

  /** Every toolbar command funnels through here: compute an edit, apply it. */
  const runAction = (a: ToolbarAction) => {
    const ed = editorRef.current
    if (!ed) return
    if (a.type === 'undo') {
      ed.undo()
      return
    }
    if (a.type === 'redo') {
      ed.redo()
      return
    }
    const st = ed.getState()
    if (!st) return
    const sel = { from: st.from, to: st.to }
    const apply = (res: EditResult | null) => {
      if (res) ed.applyEdit(res)
    }
    switch (a.type) {
      case 'inline':
        apply(toggleInline(st.text, sel, a.format, rangeAt(st.text, sel.from)))
        return
      case 'link':
        apply(toggleLink(st.text, sel, rangeAt(st.text, sel.from)))
        return
      case 'clear': {
        // Inline first: it never adds or removes a line, so the block pass can
        // keep working from the parsed spans afterwards.
        const inlined = clearInline(st.text, sel, rangeAt(st.text, sel.from))
        const doc = inlined?.doc ?? st.text
        const at = inlined ?? sel
        const blocked = convertBlocksTo(doc, { from: at.from, to: at.to }, blockInfos, { kind: 'paragraph' })
        apply(blocked ?? inlined)
        return
      }
      case 'block':
      case 'quote':
        apply(convertBlocksTo(st.text, sel, blockInfos, { kind: a.kind }))
        return
      case 'list':
        apply(toggleList(st.text, sel, a.ordered))
        return
      case 'image':
        imageInputRef.current?.click()
        return
      case 'imagePlaceholder': {
        const t = buildImagePlaceholder()
        ed.insertTemplate(t.text, t.caret, t.caretEnd)
        return
      }
      case 'table': {
        const t = buildTable(a.cols, a.rows, a.align)
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'tableAlign':
        apply(setTableAlign(st.text, sel, a.scope, a.align))
        return
      case 'carousel': {
        const t = buildCarousel(a.ratio)
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'gallery': {
        const t = buildGallery(a.cols, a.ratio)
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'math': {
        const t = buildMath(a.tex)
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'code': {
        const t = buildCodeFence(a.lang)
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'mermaid': {
        const t = buildMermaid()
        ed.insertTemplate(t.text, t.caret)
        return
      }
      case 'hr':
        ed.insertTemplate('---')
        return
      case 'signature':
        ed.insertTemplate('@signature')
        return
    }
  }

  /** Arm or disarm the format brush; arming captures the source's semantics. */
  const handleBrush = (mode: BrushMode) => {
    if (mode === 'off') {
      brushRef.current = null
      setBrush('off')
      return
    }
    const st = editorRef.current?.getState()
    if (!st) return
    brushRef.current = snapshotAt(st.text, { from: st.from, to: st.to }, blockInfos)
    setBrush(mode)
  }

  /**
   * Paint the captured format onto whatever the mouse just selected. A single
   * brush disarms only after a painting that actually changed something.
   */
  const handlePaint = () => {
    const ed = editorRef.current
    const snap = brushRef.current
    if (brush === 'off' || !ed || !snap) return
    const st = ed.getState()
    if (!st) return
    const res = applyBrush(st.text, { from: st.from, to: st.to }, snap, blockInfos)
    if (!res) return
    ed.applyEdit(res)
    if (brush === 'single') {
      brushRef.current = null
      setBrush('off')
    }
  }

  // The three panes are built once and then placed either into the desktop
  // three-column group or into the narrow single-pane switcher. Building the
  // same elements in both branches is what lets a hidden pane stay mounted:
  // switching panels, or crossing the breakpoint, does not rebuild the
  // CodeMirror view, so the caret, the scroll offset and any in-flight upload
  // survive.
  const editorPaneBody = (
    <div
      data-onboarding="editor"
      className="flex h-full min-w-0 flex-col bg-surface-sunken"
      onDragOver={(e) => e.preventDefault()}
      onDropCapture={event => {
        const file = event.dataTransfer.files[0]
        if (!file || !/\.reed$/i.test(file.name)) return
        event.preventDefault()
        event.stopPropagation()
        if (!importing) void handleImportFile(file, 'reed')
      }}
      onDrop={(e) => {
        // CodeMirror claims drops inside the editor and preventDefaults
        // them; handling those here too would open a second picker. This
        // only stops the browser navigating away from a file dropped on the
        // surrounding chrome.
        if (e.defaultPrevented) return
        e.preventDefault()
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line-2 px-3 py-1.5">
        <span className="ya-eyebrow">Markdown</span>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {activeDoc?.remoteMcp && <button data-mcp-editor-status onClick={() => setRemoteMcpOpen(true)} className="ya-link-btn !text-[11px]">
            {remoteMcp.phase === 'conflict' ? t('editor.mcp.conflict') : remoteMcp.phase === 'error' ? t('editor.mcp.error') : remoteMcp.phase === 'saving' ? t('editor.mcp.saving') : t('editor.mcp.synced')}
          </button>}
          <button data-open-ai-writing onClick={() => setAiWritingOpen(true)} className="ya-btn ya-btn-secondary ya-btn-sm">{t('editor.aiWriting')}</button>
          <button data-open-ai-diagram onClick={() => setAiDiagramOpen(true)} className="ya-btn ya-btn-secondary ya-btn-sm">{t('editor.aiDiagram')}</button>
        </div>
      </div>
      {layout.manualDiagrams && parsed.blocks.some(b => b.type === 'code' && diagramOf(b.lang)) && (
        <button className="ya-link-btn px-3 py-2 text-xs" data-reed-diagrams onClick={() => {
          changeLayout(old => ({ ...old, manualDiagrams: undefined }))
          retryDiagrams()
        }}>{t('reed.diagrams')}</button>
      )}
      <MarkdownToolbar state={toolbarState} brush={brush} onAction={runAction} onBrush={handleBrush} scrollable={phone} />
      <div className="relative min-h-0 flex-1">
        {contentReadiness.state !== 'ready' ? (
          // No body, no editor: an empty CodeMirror would look like an empty
          // article the author could type into and then save over the real one.
          <div
            data-body-state={contentReadiness.state}
            data-local-body-error={contentReadiness.retry === 'local' ? true : undefined}
            role={contentReadiness.state === 'loading' ? 'status' : undefined}
            className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"
          >
            {contentReadiness.state === 'loading' ? (
              <p data-body-loading className="text-[13px] text-ink-3">
                {t('docs.bodyLoading')}
              </p>
            ) : (
              <>
                <p data-body-state-reason className="text-[13px] text-ink-2">
                  {t(contentReadiness.reasonKey ?? 'docs.bodyLoading')}
                </p>
                {contentReadiness.retry && (
                  <button
                    data-body-retry={contentReadiness.retry}
                    data-local-retry={contentReadiness.retry === 'local' ? true : undefined}
                    onClick={retryContent}
                    disabled={retryingLocal}
                    className="ya-btn ya-btn-secondary"
                  >
                    {t('common.retry')}
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <EditorPane
            ref={editorRef}
            value={activeDoc?.content || ''}
            docKey={activeId}
            onChange={(content) => updateActive({ content })}
            onScroll={onEditorScroll}
            onLayout={onEditorLayout}
            onFiles={handleEditorFiles}
            onHtml={handleHtml}
            onViewState={setViewState}
            onPaint={brush !== 'off' ? handlePaint : undefined}
          />
        )}
        {showSample && (
          <div data-start-writing className="pointer-events-none absolute inset-x-0 top-[14%] max-h-[78%] overflow-auto px-6 text-center">
            <h2 className="text-xl font-semibold tracking-tight text-ink-1">{t('start.title')}</h2>
            <p className="mt-2 text-[13px] text-ink-2">{t('start.hint')}</p>
            <div className="mx-auto mt-5 flex max-w-md flex-wrap justify-center gap-2">
              <button className="ya-btn ya-btn-secondary ya-btn-sm pointer-events-auto" onClick={() => chooseImport('docx')}>{t('start.word')}</button>
              <button className="ya-btn ya-btn-secondary ya-btn-sm pointer-events-auto" onClick={() => chooseImport('markdown')}>{t('start.md')}</button>
              <button className="ya-btn ya-btn-secondary ya-btn-sm pointer-events-auto" onClick={() => addSampleDoc()}>{t('start.sample')}</button>
            </div>
            <button className="ya-link-btn pointer-events-auto mt-4 text-[12px]" onClick={startTour}>{t('start.tour')}</button>
          </div>
        )}
      </div>
      {activeConflict && !conflictOpen && (
        <button
          onClick={() => setConflictOpen(true)}
          className="flex shrink-0 items-center gap-2 border-t border-warn/40 bg-warn/10 px-4 py-2 text-left text-[12px] text-warn-700 transition-colors hover:bg-warn/20"
        >
          <span className="ya-unsaved-dot" />
          {t('editor.conflictBar')}
        </button>
      )}
    </div>
  )

  /** Switching modes takes the right column to that mode's own tab. */
  const changePreviewMode = useCallback((next: 'wechat' | 'cards' | 'long') => {
    setMotionOpen(false)
    setPickBlock(null)
    setPreviewMode(next)
    setSideTab(next === 'wechat' ? 'theme' : 'card')
  }, [])

  /** First open creates the iframe; later opens just show it again. */
  const openMotion = useCallback(() => {
    if (!MOTION_EMBED_URL) return
    setMotionMounted(true)
    setMotionOpen(true)
  }, [])

  /**
   * The 更多 menu owns a single 外观与语言 entry now. It lands on the settings
   * tab wherever this layout keeps the panel: the wide column, the medium
   * drawer, or the phone's side pane.
   */
  const openSettings = useCallback(() => {
    // The settings tab is part of the workspace the composer covers.
    setMotionOpen(false)
    setSideTab('settings')
    if (phone) setPane('side')
    else if (medium) setSideDrawerOpen(true)
    else setPanelOpen(true)
  }, [phone, medium])

  const longTemplate = getLoadedLongTemplate(longOptions.template)
  const longLoadedVersion = cardTemplates.templates.length + cardTemplates.publicTemplates.length + (cardTemplates.loading ? 0 : 1)
  const picking = !!activeId && pickBlock === activeId
  const onEditLine = picking ? (line: number) => {
    if (line >= edition.footerLine) { setPickBlock(null); showFooter() }
    else editEdition(previewMode, line)
  } : undefined
  const preview = previewMode === 'cards' ? (
    <Suspense fallback={<div className="p-4 text-ink-2" role="status">{t('cards.measuring')}</div>}>
      <CardsView key={activeId} ref={cardsViewRef} doc={staticDoc} source={edition.source} cover={edition.cover} onEditLine={onEditLine} title={activeDoc?.name ?? ''} accent={layout.typography?.accent ?? theme.ui.accent}
        onPublish={(index) => startPublish(index === undefined ? 'cards' : 'single', index)} onHideUrls={onHideUrls}
        sig={layout.sig} math={mathSvgs} resolveDiagram={resolveDiagram} diagramStates={viewDiagramStates}
        onRetryMath={retryMath} onRetryDiagrams={retryDiagrams}
        options={cardOptions} onStatusChange={setCardsStatus} />
    </Suspense>
  ) : previewMode === 'long' ? (
    <Suspense fallback={<div className="p-4 text-ink-2" role="status">{t('long.measuring')}</div>}>
      <LongImageView key={activeId} ref={longImageViewRef} doc={staticDoc} source={edition.source} cover={edition.cover} onEditLine={onEditLine} title={activeDoc?.name ?? ''}
        onPublish={() => startPublish('long')} onHideUrls={onHideUrls}
        sig={layout.sig} math={mathSvgs} resolveDiagram={resolveDiagram} options={longOptions}
        diagramStates={viewDiagramStates} onRetryMath={retryMath} onRetryDiagrams={retryDiagrams}
        template={longTemplate} loadedVersion={longLoadedVersion} onStatusChange={setLongStatus} />
    </Suspense>
  ) : (
    <PreviewPane
      ref={previewRef}
      html={sampleHtml ?? rendered.html}
      stats={rendered.stats}
      blockOffsets={rendered.blockOffsets}
      blocks={parsed.blocks} onEditLine={onEditLine}
      width={previewWidth}
      onWidthChange={setPreviewWidth}
      onScroll={onPreviewScroll}
      onLayout={onPreviewLayout}
      themeName={showSample ? t('start.preview') : theme.name}
    />
  )

  const previewPaneBody = (
    <div className="flex h-full min-h-0 flex-col">
      {contentReadable && (!!activeDoc?.content.trim() || edition.changed) && (
        <VersionTools changed={edition.changed} stale={edition.stale} picking={picking} cover={previewMode === 'wechat' ? edition.cover : undefined}
          onPick={() => setPickBlock(picking ? null : activeId)} open={() => editEdition(previewMode)} />
      )}
      <div className={`min-h-0 flex-1 ${picking ? 'cursor-crosshair' : ''}`}>{preview}</div>
    </div>
  )

  const applyEdition = (value: Editions | undefined) => {
    if (!editing || editing.id !== activeId || !activeDoc || !contentReadable) return false
    const before = activeDoc
    const target = editing.mode
    const next = { ...layout, editions: value }
    if (!articleLayoutSchema.safeParse(next).success) { toast.error(t('versionTools.tooBig')); return false }
    if (value?.[target]?.whole?.source !== layout.editions?.[target]?.whole?.source) void checkpointBeforeReplace(before)
    changeLayout(old => ({ ...old, editions: value }))
    return true
  }

  const sidebarPaneBody = (
    <SidePanel key={activeId}
      brandTools={<BrandPanel showFooter={previewMode === 'wechat'} layout={layout} disabled={!contentReadable} materials={materials}
        onApply={preset => { changeLayout(old => applyBrand(old, preset)); toast.success(t('brand.done')) }}
        onFooter={footer => changeLayout(old => ({ ...old, footer }))}
        onUpload={async file => {
          const { ref } = await uploadOne(file)
          changeLayout(old => ({ ...old, footer: { ...old.footer, image: ref } }))
        }}
        selection={() => {
          const current = editorRef.current?.getState()
          return current?.text.slice(current.from, current.to) ?? ''
        }}
        onInsert={text => {
          editorRef.current?.insertAt(null, text)
          if (phone) setPane('editor')
          if (medium) setSideDrawerOpen(false)
        }}
      />}
      typographyTools={<TypographyPanel value={layout.typography} disabled={!contentReadable}
        onChange={typography => changeLayout(old => ({ ...old, typography }))} />}
      extraImages={extraImages.length > 0 && (
        <div className="ya-well mb-3 rounded-xl p-2.5 text-xs text-ink-2">
          <p>{t('versionTools.footerImages')}</p>
          {extraImages.map((src, index) => (
            <div key={src} className="mt-1 flex items-center justify-between gap-2">
              <LocalThumbnail src={src} />
              <span className="truncate">{index + 1}</span>
              <button className="ya-link-btn shrink-0" data-publish-extra disabled={!!uploadingKey} onClick={() => void publishLayoutImage(src)}>{t('versionTools.send')}</button>
            </div>
          ))}
        </div>
      )}
      tab={sideTab}
      onTabChange={setSideTab}
      mode={previewMode}
      themeId={layout.themeId}
      onTheme={(id) => changeLayout(old => ({ ...old, themeId: id }))}
      renderPreview={renderThemePreview}
      themePanelVisible={!phone || pane === 'side'}
      onOpenThemes={() => navigate('/themes')}
      cardOptions={cardOptions}
      onCardOptionsChange={setCardOptions}
      cardBusy={cardsStatus.busy}
      cardTemplates={cardTemplates}
      onCardTemplateUploaded={(summary) => setCardOptions((current) => withTemplate(current, summary.template))}
      onCardTemplateDeleted={(template) => setCardOptions((current) =>
        current.template === template ? withTemplate(current, 'reed') : current)}
      longOptions={longOptions}
      onLongOptionsChange={setLongOptions}
      longBusy={longStatus.busy}
      onLongTemplateUploaded={(summary) => setLongOptions((current) => ({
        ...current,
        template: summary.template,
      }))}
      onLongTemplateDeleted={(template) => setLongOptions((current) =>
        current.template === template ? DEFAULT_LONG_OPTIONS : current)}
      materials={materials}
      meta={sourceDoc.meta}
      infoDisabled={!contentReadable}
      onSaveInfo={(base, next) => {
        const editor = editorRef.current
        const state = editor?.getState()
        if (!contentReadable || !editor || !state) return false
        if (JSON.stringify(readDocMeta(state.text)) !== JSON.stringify(base)) {
          toast.warning(t('info.changed'))
          return false
        }
        const doc = writeArticleInfo(state.text, next)
        const offset = doc.length - state.text.length
        const move = (position: number) => Math.max(0, Math.min(doc.length, position + offset))
        editor.applyEdit({ doc, from: move(state.from), to: move(state.to) })
        return true
      }}
      sig={layout.sig}
      onSig={(sig) => changeLayout(old => ({ ...old, sig }))}
      onDefaultLayout={() => {
        try { saveLayoutDefault(layout); toast.success(t('layout.savedDefault')) }
        catch { toast.error(t('layout.defaultFailed')) }
      }}
      syncScroll={settings.syncScroll}
      onSyncScrollChange={(v) => setSettings((s) => ({ ...s, syncScroll: v }))}
      zoom={settings.zoom}
      onZoomChange={(z) => setSettings((s) => ({ ...s, zoom: z }))}
      onJump={jumpToEditorLine}
      onCopyTitle={(title) => {
        void copyPlain(title).then((ok) => {
          if (ok) toast.success(t('editor.toast.titleCopied'))
          else toast.error(t('editor.toast.copyFailed'), { description: t('editor.toast.copyFailedDesc') })
        })
      }}
      onUpload={(files, item) => startUpload(files, item)}
      onClear={clearImage}
      onRemove={removeImage}
      onRecrop={(item) => void recropImage(item)}
      onPublishImage={item => void publishCachedImage(item)}
      onCarouselRatio={changeCarouselRatio}
      uploadingKey={uploadingKey}
      onOpenRemoteMcp={() => setRemoteMcpOpen(true)}
      remoteConnected={Boolean(activeDoc?.remoteMcp)}
      onStartOnboarding={startTour}
    />
  )

  return (
    <ArticlePicks.Provider value={articlePicks}>
    <div data-layout-mode={mode} className="ya-page ya-viewport ya-safe-x ya-safe-b flex flex-col overflow-hidden">
      <TopBar
        docs={docs}
        setDocs={setDocs}
        trashDocs={trashDocs}
        trashError={trashError}
        onRestoreDoc={restoreDoc}
        onPurgeDoc={purgeDoc}
        activeId={activeId}
        docName={activeDoc?.name || ''}
        onRename={(name) => {
          // Renaming an unloaded article would be overwritten by the body that
          // arrives later; the input is disabled too, this is the belt.
          if (!contentReadiness.readable) return
          updateActive({ name })
        }}
        onSelectDoc={setActiveId}
        onCreateDoc={() => addDoc()}
        onCreateSample={() => addSampleDoc()}
        onDeleteDoc={(id) => {
          const name = docs.find((d) => d.id === id)?.name || t('common.unnamedDoc')
          removeDoc(id)
          toast(t('editor.toast.docDeleted', { name }), {
            description: t('editor.toast.docDeletedDesc'),
            duration: UNDO_DELETE_MS,
            action: {
              label: t('common.undo'),
              onClick: () => {
                void undoRemove(id).then((ok) => {
                  if (ok) toast.success(t('editor.toast.restored'))
                })
              },
            },
          })
        }}
        saveStatus={saveStatus}
        readable={contentReadable}
        readableReason={contentReadiness.readable ? null : t(contentReadiness.reasonKey ?? 'docs.bodyLoading')}
        retryingLocal={retryingLocal}
        onRetryLocal={() => void retryLocalBodies()}
        onRetryCloud={() => void retryCloudSave()}
        onOpenConflict={() => setConflictOpen(true)}
        onSaveDraft={() => {
          void saveCurrentToDrafts().then((res) => {
            if (res.ok) toast.success(t('editor.toast.savedDraft'))
            else toast.error(res.message)
          })
        }}
        saving={saveStatus?.cloud === 'saving'}
        unsaved={hasUnsavedChanges || neverSaved}
        onOpenDrafts={() => navigate('/drafts')}
        onOpenMaterials={() => navigate('/materials')}
        copied={copied}
        onCopy={handleCopy}
        onExport={handleExport}
        onImport={chooseImport}
        importing={importing}
        onOpenReferences={() => navigate('/references')}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen((v) => !v)}
        onOpenSettings={openSettings}
        onOpenSidePanel={medium ? () => setSideDrawerOpen(true) : undefined}
        userName={user?.name || ''}
        signedIn={isAuthenticated}
        onLogin={() => navigate('/login')}
        onLogout={logout}
        remoteConnected={Boolean(activeDoc?.remoteMcp)}
        mode={previewMode}
        onModeChange={changePreviewMode}
        motion={motionOpen}
        onOpenMotion={openMotion}
        cardsReady={cardsStatus.ready}
        cardsExporting={cardsStatus.busy}
        cardsProgress={cardsStatus.progress}
        onExportAll={() => startPublish('cards')}
        longReady={longStatus.ready}
        longExporting={longStatus.busy}
        longProgress={{ done: longStatus.progress.done, total: longStatus.progress.total }}
        onExportLong={() => startPublish('long')}
        onCancelLong={() => longImageViewRef.current?.cancel()}
        phone={phone}
        wide={wide}
      />

      {/* 本机存储失败不是一次性提示：原因留在页面上，读不出来时可以重试 */}
      {!localFault.healthy && (
          <div
            data-local-storage-banner
            role="status"
            className="flex shrink-0 items-center justify-between gap-3 border-b border-line-2 bg-surface-sunken px-4 py-1.5 text-[12px] leading-relaxed text-ink-2"
          >
            <span className="min-w-0">{localFault.failure?.message}</span>
            <div className="flex shrink-0 gap-2">
              <button data-local-retry onClick={() => void retryLocalBodies()} disabled={retryingLocal} className="ya-btn ya-btn-secondary ya-btn-sm">{t('common.retry')}</button>
              <button data-local-export onClick={() => void handleExport('markdown')} disabled={!activeDoc || activeDoc.contentLoaded === false} className="ya-btn ya-btn-secondary ya-btn-sm">{t('saveStatus.export')}</button>
            </div>
          </div>
        )}

      <div
        data-editor-workspace
        hidden={motionOpen}
        style={motionOpen ? { display: 'none' } : undefined}
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* 手机上才需要这条说明：单面板切换怎么用；640px 起就是编辑 + 预览两栏 */}
        {phone && (
          <div data-narrow-note className="flex shrink-0 items-center justify-center border-b border-line-2 bg-surface-sunken px-3 py-1.5 text-center text-[11px] leading-relaxed text-ink-3">
            {t('editor.narrowNote')}
          </div>
        )}

        {phone ? (
          <PaneSwitcher pane={pane} onPaneChange={setPane}>
            {/* All three panes stay mounted and laid out; the inactive ones are
                only invisible, so the editor keeps its caret and scroll offset
                and an in-flight upload keeps running while another pane is up. */}
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div role="tabpanel" id="pane-editor" aria-labelledby="pane-tab-editor" data-pane="editor" className={`absolute inset-0 min-h-0 ${pane === 'editor' ? '' : 'invisible pointer-events-none'}`}>{editorPaneBody}</div>
              <div role="tabpanel" id="pane-preview" aria-labelledby="pane-tab-preview" data-pane="preview" className={`absolute inset-0 min-h-0 ${pane === 'preview' ? '' : 'invisible pointer-events-none'}`}>{previewPaneBody}</div>
              <div role="tabpanel" id="pane-side" aria-labelledby="pane-tab-side" data-pane="side" className={`absolute inset-0 min-h-0 ${pane === 'side' ? '' : 'invisible pointer-events-none'}`}>{sidebarPaneBody}</div>
            </div>
          </PaneSwitcher>
        ) : (
          <>
            <ResizablePanelGroup
              orientation="horizontal"
              className="min-h-0 flex-1"
              defaultLayout={initialLayout}
              onLayoutChange={(layout) => {
                layoutRef.current = { ...layoutRef.current, ...layout }
                try {
                  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layoutRef.current))
                } catch {
                  // 宽度记不住也不碍事
                }
              }}
            >
              {/* 左：Markdown 编辑（支持拖图上传）。中等档把最小宽度让给预览。 */}
              <ResizablePanel id="editor" defaultSize={wide ? '55%' : '50%'} minSize={wide ? '320px' : '240px'} className="min-w-0">
                {editorPaneBody}
              </ResizablePanel>

              <ResizableHandle withHandle />

              {/* 中：预览（375/677 是里面手机框的宽度，栏宽随便拖，没有上限） */}
              <ResizablePanel id="preview" defaultSize={wide ? '500px' : '50%'} minSize={wide ? '380px' : '360px'} className="min-w-0 border-l border-line-2">
                {previewPaneBody}
              </ResizablePanel>

              {/* 右：只在宽屏占一栏，且可以一直拖宽；中等档改用下面的抽屉。 */}
              {wide && panelOpen && (
                <>
                  <ResizableHandle withHandle />
                  <ResizablePanel id="sidebar" defaultSize="300px" minSize="240px" className="min-w-0">
                    {sidebarPaneBody}
                  </ResizablePanel>
                </>
              )}
            </ResizablePanelGroup>

            {/* The medium drawer reuses the same SidePanel; its selected tab is
                owned by the page so closing and reopening keeps it, and uploaded
                images already live in the page state. */}
            {medium && (
              <Sheet open={sideDrawerOpen} onOpenChange={setSideDrawerOpen}>
                <SheetContent
                  side="right"
                  data-side-drawer
                  className="w-[420px] max-w-[92vw] gap-0 border-line-2 bg-surface-base p-0 pt-10 sm:max-w-[420px]"
                >
                  <SheetHeader className="sr-only">
                    <SheetTitle>{t('editor.pane.side')}</SheetTitle>
                    <SheetDescription>{t('editor.sideDrawerDescription')}</SheetDescription>
                  </SheetHeader>
                  {sidebarPaneBody}
                </SheetContent>
              </Sheet>
            )}
          </>
        )}
      </div>

      {MOTION_EMBED_URL && motionMounted && (
        <div
          data-motion-frame-shell
          hidden={!motionOpen}
          style={motionOpen ? undefined : { display: 'none' }}
          className="relative min-h-0 flex-1"
        >
          {phone ? (
            <div
              data-motion-mobile-notice
              className="flex h-full items-center justify-center overflow-y-auto px-4 py-8"
            >
              <div className="ya-well w-full max-w-sm space-y-3 p-5 text-center">
                <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink-1)' }}>
                  {t('motion.desktopOnlyTitle')}
                </h2>
                <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                  {t('motion.desktopOnlyDesc')}
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    data-motion-back-to-editor
                    onClick={() => setMotionOpen(false)}
                    className="ya-btn ya-btn-secondary"
                  >
                    {t('motion.backToEditor')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <MotionFrame src={MOTION_EMBED_URL} onBack={() => setMotionOpen(false)} />
          )}
        </div>
      )}
      {aiWritingOpen && (
        <Suspense fallback={null}>
          <AiWritingDialog open={aiWritingOpen} onOpenChange={setAiWritingOpen} />
        </Suspense>
      )}
      {aiDiagramOpen && (
        <Suspense fallback={null}>
          <AiDiagramDialog open={aiDiagramOpen} onOpenChange={setAiDiagramOpen} />
        </Suspense>
      )}
      {editing?.id === activeId && contentReadable && (
        <Suspense fallback={null}>
          <EditionDialog key={activeId + editing.mode} open onOpenChange={open => { if (!open) setEditing(null) }}
            source={activeDoc?.content ?? ''} mode={editing.mode} value={layout.editions} onChange={applyEdition} line={editing.line}
            onConnectAi={() => {
              setMcpTarget(editing.mode)
              setEditing(null)
              setRemoteMcpOpen(true)
            }}
          />
        </Suspense>
      )}
      {remoteMcpOpen && (
        <Suspense fallback={null}>
          <RemoteMcpDialog key={activeId} open={remoteMcpOpen} target={mcpTarget} onOpenChange={open => {
            setRemoteMcpOpen(open)
            if (!open) setMcpTarget(undefined)
          }} doc={activeDoc} remote={remoteMcp} />
        </Suspense>
      )}
      {tourRun > 0 && (
        <Suspense fallback={null}>
          <OnboardingTour run={tourRun} onEnd={endTour} />
        </Suspense>
      )}
      {pendingPublish !== null && (
        <Suspense fallback={null}>
          <PublishPreflight
            report={pendingPublish.report}
            action={pendingPublish.kind}
            onClose={() => setPendingPublish(null)}
            onShowUrls={() => {
              if (!closeCurrentCheck()) return
              setUrlPreview({ id: activeId, mode: previewMode })
              if (phone) setPane('preview')
              toast.info(t('preflight.urlsShown'))
            }}
            onConfirm={confirmPublish}
            onJump={jumpToLocation}
          />
        </Suspense>
      )}

      {frameTask !== null && manualOpen === false && (
        <Suspense fallback={null}>
          <RatioPicker
            open
            label={frameTask?.item?.no ?? ''}
            alt={frameTask?.item?.alt || frameTask?.files[0]?.name || ''}
            current={frameTask?.item?.ratio}
            locked={Boolean(frameTask?.locked)}
            mode={frameTask?.mode ?? 'loose'}
            fence={frameTask?.item?.kind === '画廊' ? ':::gallery' : ':::carousel'}
            size={settings.uploadSize}
            oversize={oversizeUpload}
            busy={uploadingKey !== null}
            onCancel={() => setFrameTask(null)}
            onManual={(picked) => {
              if (!frameTask) return
              setFrameTask({ ...frameTask, ratio: picked })
              setManualOpen(true)
            }}
            onConfirm={(ratio, size) => {
              const task = frameTask
              setFrameTask(null)
              if (!task) return
              // The confirmed pick becomes the remembered default for the next
              // upload. Carousel confirmations never change it, so this stays quiet
              // for the cropping paths where the tiers are not offered.
              if (size !== settings.uploadSize) setSettings((s) => ({ ...s, uploadSize: size }))
              const next = { ...task, uploadSize: size }
              if (task.mode === 'carousel' && task.item && ratio) {
                void uploadToGroup(next.files, task.item, ratio, next.docId)
              } else {
                // Sidebar tasks fill their image slot; editor tasks insert at their
                // captured position. Keep that distinction through the picker.
                void uploadLoose(next.files, ratio, next)
              }
            }}
          />
        </Suspense>
      )}

      {manualOpen && frameTask !== null && (
        <Suspense fallback={null}>
          <ManualCropper
            open
            file={frameTask?.files[0] ?? null}
            label={frameTask?.item?.no ?? ''}
            alt={frameTask?.item?.alt || frameTask?.files[0]?.name || ''}
            ratio={
              // Carousel slides must keep one frame: a locked carousel keeps its
              // ratio, a fresh one starts at the default. Standalone images are free.
              frameTask?.mode === 'carousel'
                ? frameTask?.locked ?? frameTask?.ratio ?? DEFAULT_CAROUSEL_RATIO
                : null
            }
            busy={uploadingKey !== null}
            onCancel={() => {
              setManualOpen(false)
              setFrameTask(null)
            }}
            onConfirm={(blob, mime) => {
              const task = frameTask
              setManualOpen(false)
              setFrameTask(null)
              if (task) void uploadCroppedBlob(blob, mime, task)
            }}
          />
        </Suspense>
      )}

      {packDocs && <Suspense fallback={null}>
        <ReedExport docs={packDocs} close={() => setPackDocs(null)} />
      </Suspense>}
      <Dialog open={conflictOpen && activeConflict !== null} onOpenChange={setConflictOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{t('editor.conflict.title', { name: activeDoc?.name || t('common.unnamedDoc') })}</DialogTitle>
            <DialogDescription>
              {t('editor.conflict.desc', { time: formatMoment(activeConflict?.updatedAt ?? 0, t('editor.unknownTime')) })}
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            <p className="ya-eyebrow mb-1.5">{t('editor.conflict.cloudVersion')}</p>
            <pre
              className="max-h-[32vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface-sunken p-3 text-[12px] leading-relaxed text-ink-2"
              style={{ fontFamily: 'var(--font-mono)', boxShadow: 'var(--shadow-inset)' }}
            >
              {(activeConflict?.content ?? '').slice(0, CONFLICT_PREVIEW_CHARS)}
              {(activeConflict?.content.length ?? 0) > CONFLICT_PREVIEW_CHARS
                ? t('editor.conflict.truncated', { n: (activeConflict?.content.length ?? 0).toLocaleString() })
                : ''}
            </pre>
            <p className="mt-2 text-[11px] text-ink-3">
              {t('editor.conflict.note')}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                if (!activeDoc) return
                setConflictOpen(false)
                void resolveConflictKeepLocal(activeDoc.id)
              }}
              className="ya-btn ya-btn-primary"
            >
              {t('editor.conflict.keepLocal')}
            </button>
            <button
              onClick={() => {
                if (!activeDoc) return
                setConflictOpen(false)
                resolveConflictUseRemote(activeDoc.id)
              }}
              className="ya-btn ya-btn-secondary"
            >
              {t('editor.conflict.useRemote')}
            </button>
            <button
              onClick={() => {
                if (!activeDoc) return
                setConflictOpen(false)
                void resolveConflictKeepBoth(activeDoc.id)
              }}
              className="ya-btn ya-btn-secondary"
            >
              {t('editor.conflict.keepBoth')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <input
        ref={importRef}
        type="file"
        className="hidden"
        accept={IMPORT_ACCEPT[importKind]}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void handleImportFile(f, importKindRef.current)
          e.target.value = ''
        }}
      />

      {/* 工具栏「图片」：走和拖拽完全相同的上传 / 裁切 / 回填链路，插到光标处 */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          e.target.value = ''
          if (files.length) handleEditorFiles(files, null)
        }}
      />

      <Toaster position="bottom-center" toastOptions={{ style: { borderRadius: 10 } }} />
    </div>
    </ArticlePicks.Provider>
  )
}
