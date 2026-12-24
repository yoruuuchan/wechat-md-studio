// @vitest-environment jsdom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { articleLine, staticLine, usePreviewEdit } from './preview-edit'
import { parseMarkdown } from './parse'
import { renderDoc } from './render'
import { goldenTheme } from './themes-core'

afterEach(() => {
  vi.useRealTimers()
  window.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
})

describe('preview source locations', () => {
  it('maps nested WeChat content to source blocks without modifying the renderer HTML', () => {
    const doc = parseMarkdown('---\nauthor: 测试\n---\n\n# 标题\n\n前文\n\n> 引语\n\n最后 **一段**')
    const rendered = renderDoc(doc, goldenTheme, { layout: '', proof: '', review: '' })
    const host = document.createElement('div')
    host.innerHTML = rendered.html
    const root = host.firstElementChild!
    const before = root.outerHTML
    const paragraph = [...root.querySelectorAll('*')].find(el => el.textContent === '一段')!
    expect(articleLine(root, paragraph, doc.blocks, rendered.blockOffsets)).toBe(10)
    expect(articleLine(root, host, doc.blocks, rendered.blockOffsets)).toBeUndefined()
    expect(root.outerHTML).toBe(before)
    expect(rendered.html).not.toContain('data-reed-line')
  })

  it('uses all siblings of a multi-part block and skips hidden blocks', () => {
    const { blocks } = parseMarkdown('一\n\n二\n\n三')
    const root = document.createElement('section')
    root.innerHTML = '<h2></h2><div><img></div><p></p><p></p>'
    expect(articleLine(root, root.querySelector('img')!, blocks, [0, -1, 3])).toBe(0)
    expect(articleLine(root, root.lastElementChild!, blocks, [0, -1, 3])).toBe(4)
  })

  it('maps custom header and footer labels to the first and last body fragments', () => {
    const { blocks } = parseMarkdown('# 标题\n\n副标题\n\n正文\n\n末段')
    const root = document.createElement('div')
    root.innerHTML = '<header>Header</header><p data-reed-line="4"></p><p data-reed-line="6"></p><footer>Footer</footer>'
    expect(staticLine(root, root.querySelector('header')!, blocks)).toBe(4)
    expect(staticLine(root, root.querySelector('footer')!, blocks)).toBe(6)
  })
})

it('ignores drag, text selection, double-click, controls and disabled mode without suppressing copy', () => {
  vi.useFakeTimers()
  const { blocks } = parseMarkdown('第一段\n\n第二段')
  const edit = vi.fn()
  function Preview({ enabled }: { enabled: boolean }) {
    const events = usePreviewEdit(enabled ? edit : undefined, blocks)
    return createElement('div', events,
      createElement('p', { 'data-reed-line': '2' }, '第二段', createElement('button', null, 'PNG')),
    )
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = (enabled: boolean) => flushSync(() => root.render(createElement(Preview, { enabled })))
  render(true)
  try {
    const p = host.querySelector('p')!
    const send = (name: string, x = 1, detail = 1) => p.dispatchEvent(new MouseEvent(name, { bubbles: true, clientX: x, detail }))
    send('pointerdown')
    send('pointermove', 40)
    send('click')
    send('pointerdown')
    send('click')
    send('pointerdown')
    send('click', 1, 2)
    send('dblclick')
    host.querySelector('button')!.click()
    send('pointerdown')
    window.getSelection()?.selectAllChildren(p)
    send('click')
    expect(p.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }))).toBe(true)
    window.getSelection()?.removeAllRanges()
    vi.runAllTimers()
    expect(edit).not.toHaveBeenCalled()
    send('pointerdown')
    send('click')
    vi.runAllTimers()
    expect(edit).toHaveBeenCalledExactlyOnceWith(2)
    send('pointerdown')
    send('click')
    render(false)
    p.click()
    vi.runAllTimers()
    expect(edit).toHaveBeenCalledOnce()
  } finally {
    root.unmount()
  }
})
