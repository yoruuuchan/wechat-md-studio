import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useI18n } from '@/hooks/useI18n'
import { HISTORY_LIMIT, copyArticle, listVersions, saveVersion, subscribeToHistory, type DocVersion } from '@/lib/doc-history'
import { articleStats } from '@/lib/doc-library'
import type { DocRecord } from '@/lib/store'

export function DocVersions({ doc, onCopy }: { doc: DocRecord; onCopy: (copy: DocRecord) => void }) {
  const { lang, t } = useI18n()
  const [versions, setVersions] = useState<DocVersion[]>()
  const [label, setLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const time = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB',
    { dateStyle: 'medium', timeStyle: 'medium', hour12: false })
  useEffect(() => {
    let generation = 0
    const refresh = (id: string) => {
      if (id !== doc.id) return
      const request = ++generation
      void listVersions(id).then(rows => {
        if (request !== generation) return
        setVersions(rows)
        setFailed(false)
      }, () => { if (request === generation) setFailed(true) })
    }
    refresh(doc.id)
    const unsubscribe = subscribeToHistory(refresh)
    return () => { generation++; unsubscribe() }
  }, [doc.id, retry])

  async function save() {
    if (!label.trim() || saving || doc.contentLoaded === false) return
    setSaving(true)
    try {
      if (await saveVersion(doc, { kind: 'named', label: label.trim() })) {
        setLabel('')
        toast.success(t('history.saved'))
      }
    } catch {
      toast.error(t('history.writeError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <p className="text-[12px] leading-5 text-ink-3">{t('history.about', HISTORY_LIMIT)}</p>
      <form className="flex shrink-0 gap-2" onSubmit={event => { event.preventDefault(); void save() }}>
        <input aria-label={t('history.name')} placeholder={t('history.name')} value={label} maxLength={80}
          className="ya-input min-w-0 flex-1" onChange={event => setLabel(event.target.value)} disabled={doc.contentLoaded === false} />
        <button className="ya-btn ya-btn-primary shrink-0" disabled={saving || !label.trim() || doc.contentLoaded === false}>
          {t('history.save')}
        </button>
      </form>
      {failed && <div role="alert" className="flex items-center justify-between gap-2 text-[13px] text-bad-700">
        {t('history.readError')}
        <button className="ya-btn ya-btn-secondary ya-btn-sm" onClick={() => setRetry(n => n + 1)}>{t('common.retry')}</button>
      </div>}
      {!failed && !versions?.length && <p className="py-6 text-center text-[13px] text-ink-3">{t(versions ? 'history.empty' : 'common.loading')}</p>}
      {!!versions?.length && <ul className="ya-well min-h-0 divide-y divide-line-2 overflow-y-auto overscroll-contain px-3">
        {versions.map(version => {
          const { chars, images } = articleStats(version.content)
          return <li key={version.id} data-library-version className="py-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="break-words font-semibold">{version.label || t(version.kind === 'remote' ? 'history.remote' : 'history.auto')}</p>
                <time className="text-[12px] tabular-nums text-ink-3">{time.format(version.at)}</time>
              </div>
              <button className="ya-btn ya-btn-secondary ya-btn-sm shrink-0" onClick={() => onCopy(copyArticle(version, true))}>
                {t('history.restore')}
              </button>
            </div>
            <details className="mt-1 text-[12px] text-ink-2">
              <summary className="cursor-pointer tabular-nums">
                {t('drafts.chars', { n: chars })} · {t('drafts.images', { n: images })}{version.layout ? ` · ${version.layout.themeId}` : ''}
              </summary>
              <pre className="mt-2 whitespace-pre-wrap break-words leading-relaxed">{version.content}</pre>
            </details>
          </li>
        })}
      </ul>}
    </>
  )
}
