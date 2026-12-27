import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import EditorPage from '@/pages/EditorPage'
import { LazyRoute } from '@/components/LazyRoute'
import { useI18n } from '@/hooks/useI18n'
import type { MsgKey } from '@/lib/i18n'

// 编辑器是主入口，静态留在入口包里。其余页面按路由拆包，
// 主题库、致谢页等不再把额外页面代码和文案塞进首屏。
const loadLogin = () => import('@/pages/Login')
const loadMaterials = () => import('@/pages/Materials')
const loadDrafts = () => import('@/pages/Drafts')
const loadThemes = () => import('@/pages/Themes')
const loadReferences = () => import('@/pages/References')
const loadTerms = () => import('@/pages/Terms')
const loadFeedback = () => import('@/pages/Feedback')
const loadNotFound = () => import('@/pages/NotFound')

const ROUTE_TITLE_KEYS: Record<string, MsgKey> = {
  '/login': 'login.submit',
  '/materials': 'materials.title',
  '/drafts': 'drafts.title',
  '/themes': 'themes.title',
  '/references': 'refs.title',
  '/terms': 'terms.title',
  '/feedback': 'feedback.title',
}

function RouteTitleSync() {
  const { pathname } = useLocation()
  const { t, lang } = useI18n()

  useEffect(() => {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
    if (normalized === '/') {
      document.title = t('doc.title')
      return
    }
    const key = ROUTE_TITLE_KEYS[normalized] ?? 'nf.text'
    document.title = `${t(key)} · ${t('app.name')}`
  }, [pathname, t, lang])

  return null
}

export default function App() {
  return (
    <>
      <RouteTitleSync />
      <Routes>
        <Route path="/" element={<EditorPage />} />
        <Route path="/login" element={<LazyRoute loader={loadLogin} />} />
        <Route path="/materials" element={<LazyRoute loader={loadMaterials} />} />
        <Route path="/drafts" element={<LazyRoute loader={loadDrafts} />} />
        <Route path="/themes" element={<LazyRoute loader={loadThemes} />} />
        <Route path="/references" element={<LazyRoute loader={loadReferences} />} />
        <Route path="/terms" element={<LazyRoute loader={loadTerms} />} />
        <Route path="/feedback" element={<LazyRoute loader={loadFeedback} />} />
        <Route path="*" element={<LazyRoute loader={loadNotFound} />} />
      </Routes>
    </>
  )
}
