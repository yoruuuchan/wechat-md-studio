import { Route, Routes } from 'react-router'
import EditorPage from '@/pages/EditorPage'
import { LazyRoute } from '@/components/LazyRoute'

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

export default function App() {
  return (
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
  )
}
