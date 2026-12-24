// @vitest-environment jsdom
import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { expect, it, vi } from 'vitest'
import { typographySchema, type Typography } from '@contracts/typography'
import { TypographyPanel } from './TypographyPanel'

it('keeps each override independent, clears the last one, and guards read-only articles', () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const change = vi.fn()
  function Editor({ disabled }: { disabled: boolean }) {
    const [value, set] = useState<Typography>()
    return createElement(TypographyPanel, {
      value, disabled, onChange: next => { change(next); set(next) },
    })
  }
  const mount = (disabled: boolean) => flushSync(() => root.render(createElement(Editor, { disabled })))
  const select = (field: string, next: string) => {
    const input = host.querySelector<HTMLSelectElement>(`[data-typography="${field}"]`)!
    input.value = next
    flushSync(() => input.dispatchEvent(new Event('change', { bubbles: true })))
  }
  try {
    mount(false)
    const controls = Array.from(host.querySelectorAll<HTMLElement>('[data-typography]'), el => el.dataset.typography)
    expect(controls.sort()).toEqual(Object.keys(typographySchema.shape).sort())
    select('indent', '0')
    select('headingNumbering', 'false')
    select('headingAlign', 'left')
    expect(change).toHaveBeenLastCalledWith({ indent: 0, headingNumbering: false, headingAlign: 'left' })
    select('headingAlign', '')
    expect(change).toHaveBeenLastCalledWith({ indent: 0, headingNumbering: false })
    const hex = host.querySelector<HTMLInputElement>('input:not([type])')!
    hex.value = '135790'
    flushSync(() => hex.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(change).toHaveBeenLastCalledWith({ indent: 0, headingNumbering: false, bodyColor: '#135790' })
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-typography-reset]')!.click())
    expect(change).toHaveBeenLastCalledWith(undefined)
    select('bodySize', '14')
    select('bodySize', '')
    expect(change).toHaveBeenLastCalledWith(undefined)
    mount(true)
    change.mockClear()
    select('bodySize', '14')
    expect(change).not.toHaveBeenCalled()
  } finally {
    root.unmount()
    host.remove()
  }
})
