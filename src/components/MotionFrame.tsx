import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/hooks/useI18n'

/** The static shell loads even when the composer's script was interrupted.
 * A scene tab is created by the first successful render, including empty drafts.
 */
export default function MotionFrame({ src, onBack }: { src: string; onBack: () => void }) {
  const { t } = useI18n()
  const frame = useRef<HTMLIFrameElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading')

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let observer: MutationObserver | undefined
    let timeout: number
    const fail = () => setState('failed')
    const check = () => {
      if (!element.contentDocument?.querySelector('#scenes .tabs .tab')) return false
      window.clearTimeout(timeout)
      observer?.disconnect()
      setState('ready')
      return true
    }
    const loaded = () => {
      observer?.disconnect()
      window.clearTimeout(timeout)
      const doc = element.contentDocument
      if (!doc) return fail()
      if (check()) return
      // Keep watching after the timeout so a slow first render can recover.
      observer = new MutationObserver(check)
      observer.observe(doc, { childList: true, subtree: true })
      timeout = window.setTimeout(fail, 3000)
    }
    timeout = window.setTimeout(fail, 20000)
    element.addEventListener('load', loaded)
    element.addEventListener('error', fail)
    const doc = element.contentDocument
    if (doc?.readyState === 'complete' && doc.URL !== 'about:blank') loaded()
    return () => {
      observer?.disconnect()
      window.clearTimeout(timeout)
      element.removeEventListener('load', loaded)
      element.removeEventListener('error', fail)
    }
  }, [attempt])

  return (
    <>
      {state === 'loading' && (
        <p className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-[13px] text-ink-3" role="status">
          {t('motion.loading')}
        </p>
      )}
      {state === 'failed' && (
        <div className="absolute inset-0 flex items-center justify-center overflow-auto px-4 py-8" data-motion-error>
          <div className="ya-well w-full max-w-sm space-y-3 p-5 text-center" role="alert">
            <h2 className="text-[15px] font-semibold text-ink-1">{t('motion.loadFailed')}</h2>
            <p className="text-[13px] leading-relaxed text-ink-2">{t('motion.tryAgain')}</p>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <button type="button" className="ya-btn ya-btn-secondary" data-motion-back-to-editor onClick={onBack}>
                {t('motion.backToEditor')}
              </button>
              <button type="button" className="ya-btn ya-btn-primary" data-motion-retry
                onClick={() => { setState('loading'); setAttempt((n) => n + 1) }}>
                {t('common.retry')}
              </button>
            </div>
          </div>
        </div>
      )}
      <iframe key={attempt} ref={frame} data-motion-frame src={attempt ? `${src}&retry=${attempt}` : src}
        title={t('motion.frameTitle')} className={`h-full w-full border-0 ${state === 'ready' ? '' : 'invisible'}`} />
    </>
  )
}
