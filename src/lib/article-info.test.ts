import { describe, expect, it } from 'vitest'
import { readDocMeta } from './parse'
import { writeArticleInfo } from './article-info'
import { suggestedName, updateArticle } from './article-layout'
import { createDoc } from './store'

describe('article information', () => {
  const info = { titles: ['标题一', '标题二'], author: '清风', cover: '山与海' }
  it('round trips three fields without changing any of the article body', () => {
    const text = '# 稿件\r\n\r\n正文\r\n---\r\n'
    const next = writeArticleInfo(text, info)
    expect(readDocMeta(next)).toEqual(info)
    expect(writeArticleInfo(next, { titles: [], author: '', cover: '' })).toBe(text)
  })
  it('preserves unknown fields, lists and comments', () => {
    const text = '---\ntitles: old\n  - other\n# note\ntags:\n  - tech\ncover: old\nauthor: old\n---\n文章'
    const next = writeArticleInfo(text, info)
    expect(readDocMeta(next)).toEqual(info)
    expect(next).toContain('# note\ntags:\n  - tech')
    expect(next).not.toContain('old')
    expect(next.endsWith('\n文章')).toBe(true)
  })
  it('uses the first heading or plain text and respects an explicit name thereafter', () => {
    expect(suggestedName('导语\n\n## **山与海**')).toBe('山与海')
    const first = updateArticle(createDoc(), { content: '第一期通知\n明日集合' })
    expect(first.name).toBe('第一期通知')
    const named = updateArticle(first, { name: '交稿版' })
    expect(updateArticle(named, { content: '# 第二期' }).name).toBe('交稿版')
  })
})
