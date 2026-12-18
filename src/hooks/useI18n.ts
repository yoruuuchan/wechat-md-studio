import { useMemo, useSyncExternalStore } from 'react'
import { currentLang, i18nRevision, setLanguage, subscribeLanguage, t, type Lang } from '@/lib/i18n'

/**
 * Current UI language, a setter, and the translator bound to whatever the
 * module-level language is at render time. Components re-render when the
 * language changes (or when the lazy English dictionary finishes loading)
 * because they subscribe through this hook.
 */
export function useI18n(): { lang: Lang; setLang: (l: Lang) => void; t: typeof t } {
  const lang = useSyncExternalStore(subscribeLanguage, currentLang, currentLang)
  const rev = useSyncExternalStore(subscribeLanguage, i18nRevision, i18nRevision)
  return useMemo(() => {
    void rev
    return { lang, setLang: setLanguage, t }
  }, [lang, rev])
}
