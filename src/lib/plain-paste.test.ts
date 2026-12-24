import { expect, it } from 'vitest'
import { keepParagraphs } from './plain-paste'

it('keeps single breaks between lines of plain prose without multiplying blank lines', () => {
  expect(keepParagraphs('看星星\r\n周末\r\n\r\n北门\r\n19:00', '')).toBe('看星星\n\n周末\n\n北门\n\n19:00')
  expect(keepParagraphs('line\nline\nline', '')).toBe('line\n\nline\n\nline')
})
it('leaves Markdown, code, lists, tables and existing paragraphs untouched', () => {
  for (const input of ['# title\ncontent', '- one\n- two', '1. a\n2. b', '| A |\n|---|', 'const a = 2\nconsole.log(a)', 'a\n\nb', 'a  \nb', '> x\ny']) {
    expect(keepParagraphs(input, '')).toBeNull()
  }
  expect(keepParagraphs('a\nb', '\x60\x60\x60js\n')).toBeNull()
})
