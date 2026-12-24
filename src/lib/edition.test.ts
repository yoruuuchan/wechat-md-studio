import { describe, expect, it } from 'vitest'
import { editionTexts, editionsSchema, mapEditionText, type Edition } from '@contracts/edition'
import {
  applyWholeEdition, editEditionRow, editionImages, editionSourceLine,
  inspectEdition, projectEdition, replaceEdition,
} from './edition'
import { parseMarkdown } from './parse'

const source = '# Spring\n\nOne\n\nTwo\n\nThree'
const photo = '![Bird](img:bird)'
function edit(original: string, replacement: string) {
  return { original, count: 1, occurrence: 1, replacement }
}

describe('platform projections', () => {
  it('passes the exact document through for every untouched platform', () => {
    const original = '---\r\nauthor: Ada\r\n---\r\n\r\n<!--note-->\r\n\r\n# Spring  \r\n'
    for (const mode of ['wechat', 'cards', 'long'] as const) {
      expect(projectEdition(original, mode)).toEqual({ changed: false, stale: false, source: original })
    }
    expect(projectEdition(original, 'cards', { long: { title: 'Fall' } }).source).toBe(original)
    expect(editionSourceLine(original, 'wechat', undefined, 3)).toBe(3)
  })

  it('adds a heading after metadata, retaining CRLF and editor notes', () => {
    const original = '---\r\nauthor: Ada\r\n---\r\n<!--note-->\r\nOne'
    const cards = { title: 'Spring', titleOriginal: '', ending: 'Finish' }
    const result = inspectEdition(original, 'cards', cards)
    expect(result.projection.source).toBe('---\r\nauthor: Ada\r\n---\r\n<!--note-->\r\n# Spring\r\n\r\nOne\r\n\r\nFinish')
    expect(parseMarkdown(result.projection.source).meta.author).toBe('Ada')
    expect(result.sourceLines[result.titleLine!]).toBeUndefined()
    expect(result.sourceLines[result.endingLine!]).toBeUndefined()
    expect(result.sourceLines[result.rows[0].start!]).toBe(4)
  })

  it('routes every line in a multi-block replacement back to its own source row', () => {
    const card = { title: 'Other', titleOriginal: 'Spring', ending: 'More', edits: [
      { ...edit('One', 'A\n\nB'), breakBefore: true }, { ...edit('Two', 'C'), hidden: true },
    ] }
    const details = inspectEdition(source, 'cards', card)
    expect(details.projection).toMatchObject({ stale: false, changed: true })
    expect(parseMarkdown(details.projection.source).blocks.map(block => block.type)).toEqual([
      'heading', 'hr', 'paragraph', 'paragraph', 'paragraph', 'paragraph',
    ])
    const start = details.rows[1].start!
    expect(details.rows[2].start).toBeUndefined()
    expect(details.projection.source).not.toMatch(/Two|C/)
    expect(editionSourceLine(source, 'cards', { cards: card }, start + 2)).toBe(2)
    expect(editionSourceLine(source, 'cards', { cards: card }, details.rows[3].start!)).toBe(6)
    expect(inspectEdition(source, 'wechat', card).projection.source).not.toContain('---')
  })

  it('retains rewrites while hiding, then restores a row and drops empty state', () => {
    let cards: Edition = {}
    const row = () => inspectEdition(source, 'cards', cards).rows[2]
    cards = editEditionRow(cards, row(), { replacement: 'Second' })
    cards = editEditionRow(cards, row(), { hidden: true })
    expect(projectEdition(source, 'cards', { cards }).source).not.toContain('Second')
    cards = editEditionRow(cards, row(), { hidden: false })
    expect(projectEdition(source, 'cards', { cards }).source).toContain('Second')
    cards = editEditionRow(cards, row(), { replacement: 'Two' })
    expect(replaceEdition(undefined, 'cards', cards)).toBeUndefined()
    const long = { title: 'Long' }
    expect(replaceEdition({ cards, long }, 'cards', {})?.long).toBe(long)
  })

  it('keeps untouched paragraphs current while following a moved unique block', () => {
    const cards = { edits: [edit('Two', 'Second')] }
    const updated = 'New\n\nThree\n\nTwo\n\nFirst'
    expect(projectEdition(updated, 'cards', { cards })).toEqual({
      changed: true, stale: false, source: 'New\n\nThree\n\nSecond\n\nFirst',
    })
  })

  it('never interprets card breaks as metadata after hiding the first paragraph', () => {
    const original = 'One\n\n---\n\nTwo\n\n---\n\nThree'
    const cards = editEditionRow({}, inspectEdition(original, 'cards').rows[0], { hidden: true })
    const result = parseMarkdown(projectEdition(original, 'cards', { cards }).source)
    expect(result.blocks.map(block => block.type)).toEqual(['paragraph', 'hr', 'paragraph'])
  })

  it('excludes images in front matter and keeps gallery images grouped', () => {
    const original = '---\n' + photo + '\n---\n\n:::gallery\n![A](img:a)\n![B](img:b)\n:::'
    expect(editionImages(original).map(image => image.src)).toEqual(['img:a', 'img:b'])
    expect(inspectEdition(original, 'long').rows.map(row => row.line)).toEqual([4])
  })

  it('suspends a former section edit if the heading becomes the main title', () => {
    const original = '# Spring\n\n# Summer\n\nText'
    const cards = editEditionRow({}, inspectEdition(original, 'cards').rows[1], { hidden: true })
    expect(projectEdition('# Summer\n\nText', 'cards', { cards })).toMatchObject({
      source: '# Summer\n\nText', stale: true,
    })
  })

  it.each(['New', 'Two\n\nTwo', 'New\n\nEdited'])('suspends ambiguous or missing edits for %s', updated => {
    const cards = { edits: [edit('Two', 'Second')] }
    const details = inspectEdition(updated, 'cards', cards)
    expect(details.conflicts).toEqual(cards.edits)
    expect(details.projection).toEqual({ source: updated, stale: true, changed: true })
    const resolved = editEditionRow({}, details.rows[0], details.conflicts[0])
    expect(inspectEdition(updated, 'cards', resolved).projection).toMatchObject({ stale: false })
    expect(inspectEdition(updated, 'cards', resolved).projection.source.startsWith('Second')).toBe(true)
  })

  it('guards duplicate paragraphs with neighbour context as well as occurrence', () => {
    const original = 'A\n\nB\n\nA\n\nC'
    const row = inspectEdition(original, 'long').rows[2]
    const long = editEditionRow({}, row, { replacement: 'D' })
    expect(projectEdition(original, 'long', { long }).source).toBe('A\n\nB\n\nD\n\nC')
    expect(projectEdition('A\n\nC\n\nA\n\nB', 'long', { long }).stale).toBe(true)
    expect(projectEdition('B\n\nA\n\nC', 'long', { long }).stale).toBe(true)
  })

  it('keeps a changed or deleted heading pending explicit review', () => {
    const wechat = { title: 'Edition', titleOriginal: 'Spring' }
    for (const updated of ['# Winter\n\nOne', 'One']) {
      expect(projectEdition(updated, 'wechat', { wechat })).toMatchObject({ source: updated, stale: true })
    }
  })

  it('supports independent rewrites, empty MCP updates and later block edits', () => {
    const wechat = { ending: 'Read more' }
    const value = applyWholeEdition(source, 'cards', { wechat, cards: { title: 'Draft' } }, 'One\n\nTwo')
    expect(value.wechat).toBe(wechat)
    expect(value.cards?.title).toBeUndefined()
    const cards = editEditionRow(value.cards!, inspectEdition(source, 'cards', value.cards).rows[1], { replacement: '2' })
    expect(projectEdition(source, 'cards', { cards })).toEqual({ source: 'One\n\n2', stale: false, changed: true })
    expect(projectEdition('Changed', 'cards', { cards })).toMatchObject({ stale: true, source: 'One\n\n2' })
    expect(editionSourceLine(source, 'cards', { cards }, 2)).toBeUndefined()
    const empty = editionsSchema.parse(applyWholeEdition(source, 'cards', value, ''))
    expect(projectEdition(source, 'cards', empty).source).toBe('')
  })

  it('lists accessible non-example cover candidates once and detects a removed cover', () => {
    const local = 'reed-local:00000000-0000-4000-8000-000000000000'
    const pictures = [photo, photo, '~~~', '![Sample](img:sample)', '~~~', '<!--', '![x](img:hidden)', '-->',
      '![Local](' + local + ')', '![Empty]()'].join('\n\n')
    expect(editionImages(pictures)).toEqual([{ src: 'img:bird', alt: 'Bird' }, { src: local, alt: 'Local' }])
    const wechat = { cover: local }
    expect(projectEdition(pictures, 'wechat', { wechat })).toMatchObject({ cover: local, source: pictures, stale: false })
    expect(projectEdition(photo, 'wechat', { wechat })).toEqual({ source: photo, changed: true, stale: true })
    expect(editionsSchema.safeParse({ long: { cover: 'javascript:example()' } }).success).toBe(false)
  })

  it('rewrites image references in portable copies without losing exact anchors', () => {
    const cards = { whole: { base: photo, source: photo }, cover: 'img:bird', ending: photo,
      edits: [{ ...edit(photo, photo), before: photo, after: photo }] }
    const texts = editionTexts({ cards })
    expect(texts).toHaveLength(8)
    const rewrite = (text: string) => text.replaceAll('img:bird', 'img:swan')
    const value = mapEditionText({ cards }, rewrite, rewrite)
    expect(editionTexts(value).every(text => text.includes('img:swan'))).toBe(true)
    expect(projectEdition(rewrite(photo), 'cards', value)).toMatchObject({ stale: false, cover: 'img:swan' })
    expect(cards.cover).toBe('img:bird')
  })
})
