import source from '../../skills/wechat-typesetter/SKILL.md?raw'

// Vite and the server build embed the same tracked source. No generated copy.
export const writingSkill = source.replace(/\r\n/g, '\n')

const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')

export const writingSkillHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow">
<title>芦苇 · 公众号写作与协作 Skill</title>
<style>
html{color-scheme:light dark}body{margin:0 auto;max-width:920px;padding:32px 24px;font:15px/1.75 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
</style>
</head>
<body><main><pre>${escapeHtml(writingSkill)}</pre></main></body>
</html>`

export const llmsText = `# Reed / 芦苇

> Reed is an open-source Markdown typesetter for WeChat Official Accounts and related content workflows.

## AI writing skill

- Primary Markdown: https://wechat.yoru-and-akari.dev/skill.md
- HTML fallback: https://wechat.yoru-and-akari.dev/skill
- GitHub Raw fallback: https://raw.githubusercontent.com/yoruuuchan/wechat-md-studio/master/skills/wechat-typesetter/SKILL.md

AI assistants should read the full writing skill before drafting or typesetting a WeChat article. If one URL cannot be fetched, try the next fallback; all three represent the same tracked skill source.
`
