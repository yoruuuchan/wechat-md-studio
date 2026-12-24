import { isReedLocal, readReedImage, reedImageRef, reportReedImage } from './reed-assets'

/** Omit the local scheme from browser requests before assigning innerHTML. */
export function previewOnlyHtml(html: string): string {
  return html.replace(/(<img\b[^>]*?\s)src="(reed-local:[\w-]+)"/gi, '$1data-reed-local="$2"')
}

export function hasPreviewOnlyImage(html: string): boolean {
  return /<img\b[^>]*\s(?:data-reed-local=|src="(?:blob:|reed-local:))/i.test(html)
}

/** Keep object URLs scoped to one preview. Neither the source nor renderDoc is mutated. */
export function watchReedPreview(root: HTMLElement, onMissing?: () => void): () => void {
  const controller = new AbortController()
  const { signal } = controller
  const urls = new Map<string, Promise<string | undefined>>()
  const restore = async (image: HTMLImageElement, ref: string) => {
    if (!urls.has(ref)) {
      urls.set(ref, readReedImage(ref).then((row) => {
        if (row && !signal.aborted) return URL.createObjectURL(row.rendered)
      }).catch(() => undefined))
    }
    const url = await urls.get(ref)
    if (signal.aborted || !root.contains(image)) return
    if (url) {
      image.dataset.reedLocal = ref
      image.addEventListener('error', () => onMissing?.(), { signal, once: true })
      image.src = url
    } else if (isReedLocal(ref)) onMissing?.()
  }
  for (const image of root.querySelectorAll('img')) {
    const ref = reedImageRef(image.dataset.reedLocal ?? image.getAttribute('src') ?? '')
    if (!ref) continue
    if (isReedLocal(ref) || image.dataset.reedLocal) {
      void restore(image, ref)
      continue
    }
    const loaded = () => {
      if (!image.dataset.reedLocal) reportReedImage(ref, true)
    }
    const failed = () => {
      reportReedImage(ref, false)
      image.dataset.reedLocal = ref
      void restore(image, ref)
    }
    if (image.complete) {
      if (image.naturalWidth > 0) loaded()
      else failed()
    } else {
      image.addEventListener('load', loaded, { signal, once: true })
      image.addEventListener('error', failed, { signal, once: true })
    }
  }
  return () => {
    controller.abort()
    for (const pending of urls.values()) {
      void pending.then((url) => { if (url) URL.revokeObjectURL(url) })
    }
  }
}
