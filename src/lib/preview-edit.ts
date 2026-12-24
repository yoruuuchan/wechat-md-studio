import { useEffect, useRef, type HTMLAttributes } from 'react'
import type { Block } from './types'

/** Use renderDoc's child offsets without modifying the copyable WeChat HTML. */
export function articleLine(root: Element, target: Element, blocks: readonly Block[], offsets: readonly number[]) {
  let child: Element | null = target
  while (child && child.parentElement !== root) child = child.parentElement
  if (!child) return
  const index = Array.prototype.indexOf.call(root.children, child)
  // A single block can emit several siblings. A skipped block has offset -1.
  for (let i = offsets.length - 1; i >= 0; i--) {
    if (offsets[i] >= 0 && offsets[i] <= index) return blocks[i]?.line
  }
}

/** The paginator and the long renderer retain block lines on their own markup.
 * Cover text is extracted from the body and reinserted into template slots. */
export function staticLine(root: Element, target: Element, blocks: readonly Block[]) {
  const block = target.closest<HTMLElement>('[data-reed-line]')
  if (block && root.contains(block)) {
    const line = Number(block.dataset.reedLine)
    if (Number.isInteger(line) && line >= 0) return line
  }
  const heading = blocks.findIndex((b) => b.type === 'heading' && !b.numbered)
  if (heading >= 0) {
    if (target.closest('[data-slot="subtitle"], .xhs-cover-copy p')) return blocks[heading + 1]?.line ?? blocks[heading].line
    if (target.closest('[data-slot="title"], [data-slot="article-title"], .xhs-cover')) return blocks[heading].line
  }
  // Template-owned labels, headers and footers have no independent source.
  const anchors = root.querySelectorAll<HTMLElement>('[data-reed-line]')
  let nearest = anchors[0]
  for (const anchor of anchors) {
    if (target.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING) break
    nearest = anchor
  }
  if (nearest) return Number(nearest.dataset.reedLine)
  if (target.closest('[data-card-kind="end"]')) return blocks.at(-1)?.line
  return blocks[heading]?.line ?? blocks[0]?.line
}

/** Listen on the preview host only. Selection, dragging and copy retain the
 * browser's default behavior, including the second click of a double-click. */
export function usePreviewEdit(
  onEditLine: ((line: number) => void) | undefined,
  blocks: readonly Block[] | undefined,
  locate: (root: Element, target: Element, blocks: readonly Block[]) => number | undefined = staticLine,
): HTMLAttributes<HTMLDivElement> {
  const press = useRef<{ x: number; y: number; canceled: boolean } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const enabled = Boolean(onEditLine)
  useEffect(() => () => {
    window.clearTimeout(timer.current)
    press.current = null
  }, [enabled, blocks])
  if (!onEditLine || !blocks) return {}
  const selecting = () => window.getSelection()?.isCollapsed === false
  const cancel = () => {
    if (press.current) press.current.canceled = true
    window.clearTimeout(timer.current)
  }
  return {
    onPointerDown(event) {
      window.clearTimeout(timer.current)
      press.current = { x: event.clientX, y: event.clientY, canceled: selecting() || event.button !== 0 }
    },
    onPointerMove(event) {
      const start = press.current
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) start.canceled = true
    },
    onPointerCancel: cancel,
    onDragStart: cancel,
    onDoubleClick: cancel,
    onCopyCapture: cancel,
    onClick(event) {
      const start = press.current
      press.current = null
      const target = event.target
      if (!(target instanceof Element) || event.defaultPrevented || event.button !== 0 || event.detail > 1 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || selecting() ||
        start?.canceled || (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) ||
        target.closest('a[href],button,input,textarea,select,summary,[role="button"],[contenteditable="true"]')) return
      const host = event.currentTarget
      const line = locate(host, target, blocks)
      if (line === undefined) return
      const edit = () => { if (!selecting() && host.isConnected) onEditLine(line) }
      if (event.detail === 0) edit()
      else timer.current = window.setTimeout(edit, 240)
    },
  }
}
