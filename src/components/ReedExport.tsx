import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useI18n } from '@/hooks/useI18n'
import { bundleFilename, safeFilename } from '@/lib/import-export'
import { exportReed, hasReedTemplates, ReedError } from '@/lib/reed-package'
import { showPackageReceipt } from '@/lib/reed-receipt'
import type { DocRecord } from '@/lib/store'

export default function ReedExport({ docs, close }: { docs: DocRecord[]; close: () => void }) {
  const { t } = useI18n()
  const [includeTemplates, setIncludeTemplates] = useState(false)
  const [busy, setBusy] = useState(false)
  const download = async () => {
    if (busy) return
    setBusy(true)
    try {
      const result = await exportReed(docs, { includeTemplates })
      const filename = docs.length === 1
        ? safeFilename(docs[0].name, t('io.fallbackArticle'), 'reed')
        : bundleFilename(docs.length).replace(/\.json$/, '.reed')
      const { downloadCardBlob } = await import('@/lib/cards-export')
      downloadCardBlob(result.blob, filename)
      showPackageReceipt('exported', docs.length, result)
      close()
    } catch (error) {
      toast.error(error instanceof ReedError ? t(`reed.${error.code}`) : t('editor.toast.bundleFailed'))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!busy && !open) close() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t('reed.title', { n: docs.length })}</DialogTitle>
        <DialogDescription>{t('reed.note')}</DialogDescription>
      </DialogHeader>
      {hasReedTemplates(docs) && (
        <label className="flex gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={includeTemplates} disabled={busy} onChange={event => setIncludeTemplates(event.target.checked)} />
          {t('reed.rights')}
        </label>
      )}
      <div className="flex justify-end gap-2">
        <button className="ya-btn ya-btn-secondary" disabled={busy} onClick={close}>{t('common.cancel')}</button>
        <button className="ya-btn ya-btn-primary" data-reed-download disabled={busy} onClick={() => void download()}>
          {busy ? t('reed.busy') : t('reed.confirm')}
        </button>
      </div>
    </DialogContent>
  </Dialog>
}
