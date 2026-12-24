import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { saveVersion, sameVersion } from '@/lib/doc-history'
import { t } from '@/lib/i18n'
import type { DocRecord } from '@/lib/store'

export const HISTORY_INTERVAL_MS = 60_000

/** A fixed cadence also catches continuous typing. Opening or renaming a doc is free. */
export function useDocumentHistory(active: DocRecord | undefined) {
  const current = active?.contentLoaded === false ? undefined : active
  const id = current?.id
  const latest = useRef(current)
  useEffect(() => { latest.current = current }, [current])

  useEffect(() => {
    let baseline = latest.current
    if (!baseline) return
    let reported = false
    const flush = () => {
      const doc = latest.current
      if (!doc || doc.id !== id || !baseline || sameVersion(doc, baseline)) return
      const previous = baseline
      baseline = doc
      void saveVersion(doc).then(() => { reported = false }).catch(() => {
        if (baseline === doc) baseline = previous
        if (!reported) toast.error(t('history.writeError'), { id: 'history-error' })
        reported = true
      })
    }
    const hide = () => { if (document.visibilityState === 'hidden') flush() }
    const timer = window.setInterval(flush, HISTORY_INTERVAL_MS)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [id])
}
