import { z } from 'zod'

// Keep the editor and every import route on the same finite sets of CSS values.
const gap = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64]
export const typographyChoices = {
  bodySize: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  lineHeight: [1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.75, 1.8, 1.9, 2, 2.1, 2.2, 2.4, 2.5],
  letterSpacing: [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3],
  paragraphGap: gap,
  indent: [0, 1, 2],
  headingSize: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 28, 30, 32, 36],
  headingBefore: gap,
  headingAfter: gap,
  imageRadius: [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32],
  imageBefore: gap,
  imageAfter: gap,
  pageGutter: [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48],
}
export const headingAlignments = ['left', 'center', 'right'] as const

const choice = (key: keyof typeof typographyChoices) =>
  z.number().refine(value => typographyChoices[key].includes(value)).optional()
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
const toggle = z.boolean().optional()

/** Missing fields inherit their current theme, including when switching themes. */
export const typographySchema = z.strictObject({
  bodySize: choice('bodySize'),
  bodyColor: color,
  lineHeight: choice('lineHeight'),
  letterSpacing: choice('letterSpacing'),
  paragraphGap: choice('paragraphGap'),
  indent: choice('indent'),
  headingSize: choice('headingSize'),
  headingColor: color,
  headingAlign: z.enum(headingAlignments).optional(),
  headingNumbering: toggle,
  headingBefore: choice('headingBefore'),
  headingAfter: choice('headingAfter'),
  boldColor: color,
  underline: toggle,
  highlight: color,
  imageRadius: choice('imageRadius'),
  imageCaptions: toggle,
  imageNumbers: toggle,
  imageBefore: choice('imageBefore'),
  imageAfter: choice('imageAfter'),
  pageGutter: choice('pageGutter'),
  background: color,
  accent: color,
})

export type Typography = z.infer<typeof typographySchema>
