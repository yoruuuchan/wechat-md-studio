import { useState } from 'react'
import { useI18n } from '@/hooks/useI18n'
import type { DocMeta } from '@/lib/types'

export function ArticleInfo({ meta, onSave, disabled }: {
  meta: DocMeta
  onSave: (base: DocMeta, next: DocMeta) => boolean
  disabled: boolean
}) {
  const { t } = useI18n()
  const [base, setBase] = useState<DocMeta | null>(null)
  if (!base) return (
    <button className="ya-link-btn mb-3 text-xs" disabled={disabled} data-edit-info onClick={() => setBase(meta)}>
      {t('info.edit')}
    </button>
  )
  return (
    <form className="mb-4 space-y-3 text-[12px] text-ink-2" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      if (onSave(base, {
        titles: String(data.get('titles')).split('\n'), author: String(data.get('author')), cover: String(data.get('cover')),
      })) setBase(null)
    }}>
      <label className="block">{t('info.titles')}
        <textarea name="titles" rows={3} className="ya-input mt-1 !h-auto w-full resize-y" defaultValue={base.titles.join('\n')} />
      </label>
      <label className="block">{t('info.author')}
        <input name="author" className="ya-input mt-1 w-full" defaultValue={base.author} />
      </label>
      <label className="block">{t('panel.cover.label')}
        <input name="cover" className="ya-input mt-1 w-full" defaultValue={base.cover} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="ya-btn ya-btn-primary ya-btn-sm" type="submit" data-save-info disabled={disabled}>{t('info.save')}</button>
        <button className="ya-btn ya-btn-secondary ya-btn-sm" type="button" onClick={() => setBase(null)}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}
