// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditionDialog } from './EditionDialog'
import { projectEdition, type Editions } from '@/lib/edition'

const input = (selector: string) => document.querySelector<HTMLTextAreaElement>('[data-edition-' + selector + ']')!
const click = (selector: string) => act(() => input(selector).click())
function type(selector: string, value: string) {
  const field = input(selector)
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!
  act(() => {
    setter.call(field, value)
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

describe('platform editor', () => {
  let root: Root
  const source = '# Spring\n\nOne\n\nTwo\n\nThree'
  const onChange = vi.fn<(value: Editions | undefined) => void>()
  const onConnectAi = vi.fn()
  const open = (extra: Partial<ComponentProps<typeof EditionDialog>> = {}) => act(() => {
    root.render(createElement(EditionDialog, {
      open: true, onOpenChange: vi.fn(), mode: 'cards', source, onChange, onConnectAi, ...extra,
    }))
  })
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    root = createRoot(document.createElement('div'))
  })
  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('can choose a cover straight from an image selected in the preview', () => {
    open({ source: '# Weekend\n\n![Coast](img:coast)', line: 2 })
    click('cover="0"')
    click('apply')
    expect(onChange).toHaveBeenCalledWith({ cards: { cover: 'img:coast' } })
  })

  it('keeps a rejected edit open so the author can fix it', () => {
    const onOpenChange = vi.fn()
    open({ line: 2, onOpenChange, onChange: () => false })
    type('text', 'Updated')
    click('apply')
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(input('text').value).toBe('Updated')
  })

  it('selects a preview block, stages changes and preserves concurrent edits on other platforms', () => {
    open({ line: 4 })
    expect(input('text').value).toBe('Two')
    expect(input('apply').disabled).toBe(true)
    type('text', 'Edited')
    click('break')
    click('hide')
    expect(input('text').disabled).toBe(true)
    click('hide')
    type('select', 'ending')
    type('ending', 'Bye')
    click('item="title"')
    type('title', 'New title')
    const wechat = { title: 'Other' }
    open({ value: { wechat } })
    expect(onChange).not.toHaveBeenCalled()
    click('apply')
    const value = onChange.mock.calls[0][0]
    expect(value?.wechat).toBe(wechat)
    expect(projectEdition(source, 'cards', value).source).toBe('# New title\n\nOne\n\n---\n\nEdited\n\nThree\n\nBye')
  })

  it('avoids stale writes when a source or the open edition changed elsewhere', () => {
    open()
    type('text', 'Draft')
    open({ source: 'New source' })
    expect(input('apply').disabled).toBe(true)
    open({ value: { cards: { ending: 'Other' } } })
    expect(input('apply').disabled).toBe(true)
    click('apply')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps edits paused until an author selects a new destination or restores the source', () => {
    open({ value: { cards: { edits: [{ original: 'Deleted', occurrence: 1, count: 1, replacement: 'New' }] } } })
    expect(input('apply').disabled).toBe(true)
    type('destination', '4')
    click('attach')
    expect(input('text').value).toBe('New')
    click('restore')
    expect(input('text').value).toBe('Two')
    click('apply')
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('makes the AI connection explicit, sends the original prompt only on request and allows an independent rewrite', () => {
    open({ value: { cards: { ending: 'Old' } } })
    act(() => { input('tab="ai"').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(input('prompt').value).toContain(source)
    expect(input('apply').disabled).toBe(true)
    expect(onConnectAi).not.toHaveBeenCalled()
    click('connect')
    expect(onConnectAi).toHaveBeenCalledOnce()
    type('rewrite', 'New')
    expect(input('connect').disabled).toBe(true)
    click('apply')
    expect(onChange).toHaveBeenCalledWith({ cards: { whole: { source: 'New', base: source } } })
  })

  it('keeps manual changes to an independent copy when confirming a new source', () => {
    const cards = { whole: { source: 'Original', base: 'Old' }, edits: [
      { original: 'Original', count: 1, occurrence: 1, replacement: 'Local' },
    ] }
    open({ value: { cards } })
    click('keep-whole')
    expect(input('text').value).toBe('Local')
    click('apply')
    expect(projectEdition(source, 'cards', onChange.mock.calls[0][0])).toEqual({
      source: 'Local', changed: true, stale: false,
    })
  })
})
