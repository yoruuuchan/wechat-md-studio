import { expect, it } from 'vitest'
import { aiWritingPrompt } from './ai-writing'
import { currentLang, ensureLanguageLoaded, setLanguage } from './i18n'

it.each(['zh', 'en'] as const)('includes separate, directly usable Skill links in the %s prompt', async (lang) => {
  const previous = currentLang()
  try {
    await ensureLanguageLoaded(lang)
    setLanguage(lang)
    const prompt = aiWritingPrompt()
    expect(prompt.split('\n').filter((line) => line.startsWith('https://'))).toEqual([
      'https://wechat.yoru-and-akari.dev/skill.md',
      'https://raw.githubusercontent.com/yoruuuchan/wechat-md-studio/master/skills/wechat-typesetter/SKILL.md',
    ])
    expect(prompt).not.toMatch(/\{\w+\}/)
  } finally {
    setLanguage(previous)
  }
})
