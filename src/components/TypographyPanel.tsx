import { RotateCcw } from 'lucide-react'
import { headingAlignments, typographyChoices, typographySchema, type Typography } from '@contracts/typography'
import { useI18n } from '@/hooks/useI18n'

interface Props {
  value?: Typography
  onChange: (value: Typography | undefined) => void
  disabled?: boolean
}

const groups = [
  ['body', ['bodySize', 'bodyColor', 'lineHeight', 'letterSpacing', 'paragraphGap', 'indent']],
  ['headings', ['headingSize', 'headingColor', 'headingAlign', 'headingNumbering', 'headingBefore', 'headingAfter']],
  ['emphasis', ['boldColor', 'underline', 'highlight']],
  ['images', ['imageRadius', 'imageCaptions', 'imageNumbers', 'imageBefore', 'imageAfter']],
  ['page', ['pageGutter', 'background', 'accent']],
] as const satisfies ReadonlyArray<readonly [string, readonly (keyof Typography)[]]>

const seeds = {
  bodyColor: '#333333', headingColor: '#1f2937', boldColor: '#17365d',
  highlight: '#ffef99', background: '#ffffff', accent: '#1677ff',
}
const input = 'ya-input !h-8 min-w-0 flex-1 !px-2 !text-[12px]'

/** Native controls match the card customizer and stay usable in the mobile sheet. */
export function TypographyPanel({ value, onChange, disabled }: Props) {
  const { t } = useI18n()
  const count = Object.keys(value ?? {}).length
  const update = (field: keyof Typography, next?: string | boolean | number) => {
    if (disabled || value?.[field] === next) return
    const result = { ...value, [field]: next }
    if (next === undefined) delete result[field]
    const parsed = typographySchema.safeParse(result)
    if (parsed.success) onChange(Object.keys(parsed.data).length ? parsed.data : undefined)
  }
  const inherited = t('typography.default')

  function control(field: keyof Typography) {
    const name = t(`typography.${field}`)
    if (Object.hasOwn(seeds, field)) {
      const key = field as keyof typeof seeds
      const hex = value?.[key]
      const reset = t('typography.reset', { name })
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <label className="relative h-7 w-7 shrink-0 overflow-hidden rounded-lg border border-line-2 focus-within:ring-2 focus-within:ring-primary-500">
            <span className="absolute inset-0" style={{ background: hex ?? 'repeating-linear-gradient(45deg, var(--surface-base) 0 4px, var(--line-2) 4px 5px)' }} />
            <input type="color" data-typography={field} aria-label={name} value={hex ?? seeds[key]}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              onChange={event => update(field, event.target.value)} />
          </label>
          <input key={hex ?? ''} className={input} aria-label={t('typography.hex', { name })}
            defaultValue={hex} placeholder={inherited} maxLength={7} spellCheck={false}
            onKeyDown={event => {
              if (event.key === 'Escape') event.currentTarget.value = hex ?? ''
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            onBlur={event => {
              const text = event.currentTarget.value.trim()
              if (!text) update(field)
              else if (/^#?[\da-f]{6}$/i.test(text)) update(field, text.startsWith('#') ? text : `#${text}`)
              else event.currentTarget.value = hex ?? ''
            }} />
          <button type="button" title={reset} aria-label={reset} className="ya-tool !h-8" disabled={!hex}
            onClick={() => update(field)}><RotateCcw size={13} aria-hidden="true" /></button>
        </div>
      )
    }

    const numeric = Object.hasOwn(typographyChoices, field)
    const unit = field === 'indent' ? 'em' : field === 'lineHeight' ? '×' : 'px'
    return (
      <select data-typography={field} className={input} aria-label={name} value={String(value?.[field] ?? '')}
        onChange={event => {
          const raw = event.target.value
          update(field, raw === '' ? undefined : numeric ? Number(raw) : field === 'headingAlign' ? raw : raw === 'true')
        }}>
        <option value="">{inherited}</option>
        {numeric ? typographyChoices[field as keyof typeof typographyChoices].map(n =>
          <option key={n} value={n}>{n} {unit}</option>,
        ) : field === 'headingAlign' ? headingAlignments.map(align =>
          <option key={align} value={align}>{t(`typography.${align}`)}</option>,
        ) : (
          <>
            <option value="true">{t('typography.show')}</option>
            <option value="false">{t('typography.hide')}</option>
          </>
        )}
      </select>
    )
  }

  return (
    <details className="ya-well mt-4 p-3" data-typography-panel>
      <summary className="cursor-pointer text-[13px] font-medium text-ink-1">
        {t('typography.title')}
        {count > 0 && <span className="ml-2 text-[11px] font-normal text-ink-3">{t('typography.changed', { count })}</span>}
      </summary>
      <fieldset className="mt-2 min-w-0 text-[12px] text-ink-2 disabled:opacity-60" disabled={disabled}>
        {count > 0 && (
          <button type="button" className="ya-link-btn mb-2 inline-flex items-center gap-1" data-typography-reset
            onClick={() => onChange(undefined)}><RotateCcw size={12} aria-hidden="true" />{t('typography.resetAll')}</button>
        )}
        {groups.map(([group, fields]) => (
          <details key={group} open={group === 'body'} className="border-t border-line-1" data-typography-group={group}>
            <summary className="cursor-pointer py-2.5 font-medium">{t(`typography.${group}`)}</summary>
            <div className="space-y-2 pb-3">
              {fields.map(field => (
                <div key={field} className="grid min-w-0 grid-cols-[35%_minmax(0,1fr)] items-center gap-1.5">
                  <span className="leading-snug">{t(`typography.${field}`)}</span>
                  {control(field)}
                </div>
              ))}
              {group === 'page' && <p className="text-[11px] leading-relaxed text-ink-3">{t('typography.gutterNote')}</p>}
            </div>
          </details>
        ))}
      </fieldset>
    </details>
  )
}
