import { useEffect, useRef } from 'react'
import { watchReedPreview } from '@/lib/reed-preview'
import { MousePointerClick, PencilLine } from 'lucide-react'
import { toast } from 'sonner'
import { useI18n } from '@/hooks/useI18n'
import { copyPlain } from '@/lib/clipboard'
import { resolveImgSrc } from '@/lib/image'
import { isReedLocal } from '@/lib/reed-assets'

export function VersionTools({ changed, stale, picking, onPick, open, cover }: {
  changed: boolean; stale: boolean; picking: boolean; onPick: () => void; open: () => void; cover?: string
}) {
  const { t } = useI18n()
  return (
    <div data-version-tools className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-1 bg-surface-base px-3 py-1.5 text-[11px]">
      {stale ? (
        <button data-review-version onClick={open} className="mr-auto font-medium text-warn-700">{t('versionTools.review')}</button>
      ) : (
        <span className="mr-auto text-ink-3">{t(picking ? 'versionTools.hint' : changed ? 'versionTools.adjusted' : 'versionTools.follow')}</span>
      )}
      {cover && !isReedLocal(cover) && (
        <button className="ya-link-btn !text-[11px]" data-copy-cover onClick={async () =>
          (await copyPlain(resolveImgSrc(cover))) ? toast.success(t('versionTools.coverCopied')) : toast.error(t('editor.toast.copyFailed'))
        }>{t('versionTools.cover')}</button>
      )}
      <button className="ya-tool flex items-center gap-1 rounded-md px-1 py-1 aria-pressed:text-brand" aria-pressed={picking} onClick={onPick} data-pick-version-block>
        <MousePointerClick aria-hidden size={13} />{t(picking ? 'versionTools.cancel' : 'versionTools.pick')}
      </button>
      <button className="ya-link-btn flex items-center gap-1" onClick={open} data-edit-version>
        <PencilLine aria-hidden size={13} />{t(changed ? 'versionTools.edit' : 'versionTools.open')}
      </button>
    </div>
  )
}

export function LocalThumbnail({ src }: { src: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (ref.current) return watchReedPreview(ref.current)
  }, [src])
  return <span ref={ref}><img key={src} alt="" className="h-14 w-20 rounded object-contain" data-reed-local={src} /></span>
}
