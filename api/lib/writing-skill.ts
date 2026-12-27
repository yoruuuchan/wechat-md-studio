import { WRITING_SKILL_RAW_URL, WRITING_SKILL_URL } from '@contracts/remote-mcp'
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
<meta name="description" content="芦苇公众号写作与协作 Skill：让 AI 按公众号排版规范直接生成或协作修改 Markdown 稿件。">
<meta name="robots" content="index,follow">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<title>芦苇 · 公众号写作与协作 Skill</title>
<style>
html{color-scheme:light dark}body{margin:0 auto;max-width:920px;padding:32px 24px;font:15px/1.75 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}nav{margin-bottom:20px;padding-bottom:12px;border-bottom:1px solid rgba(128,128,128,.25);font-family:system-ui,-apple-system,sans-serif;font-size:13px}nav a{color:inherit;opacity:.75;text-decoration:none}nav a:hover{opacity:1;text-decoration:underline}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
</style>
</head>
<body><nav><a href="/">← 返回芦苇编辑器 / Back to Reed</a></nav><main><pre>${escapeHtml(writingSkill)}</pre></main></body>
</html>`

export const llmsText = `# Reed / 芦苇

> Reed is an open-source Markdown typesetter for WeChat Official Accounts and related content workflows.

## AI writing skill

- Primary Markdown: ${WRITING_SKILL_URL}
- HTML fallback: https://wechat.yoru-and-akari.dev/skill
- GitHub Raw fallback: ${WRITING_SKILL_RAW_URL}

AI assistants should read the full writing skill before drafting or typesetting a WeChat article. If one URL cannot be fetched, try the next fallback; all three represent the same tracked skill source.
`
