/** A pasted notification often has one item per line. Leave structured input alone. */
export function keepParagraphs(raw: string, before: string): string | null {
  if (!raw.includes('\n') || raw.length > 250_000) return null
  const text = raw.replace(/\r\n?/g, '\n')
  if (!/\S.*\n[ \t]*\S/.test(text)) return null
  if (/^(?: {4}|\t|\s{0,3}(?:#{1,6}\s|[-*+>]\s?|\d+[.)]\s|[|>]|:::|@signature|~~~|\x60{3}|\$\$|___|<|\/\/|(?:const|let|var|import|def|class|function|export|return)\s))/m.test(text)) return null
  if (/(?:\]\(|\*\*|__|==|~~|\x60| {2}\n|[;{}]\s*$)/m.test(text)) return null
  // A plain clipboard can still be destined for a code sample or a table cell.
  if ((before.match(/^\s{0,3}(?:\x60{3,}|~{3,}|\$\$|:::)/gm)?.length ?? 0) % 2 ||
    /(?:^|\n)[ \t]*(?:\||[-*+>] |\d+[.)] |#|:::)[^\n]*$/.test(before)) return null
  return text.replace(/(\S[ \t]*)\n(?=[ \t]*\S)/g, '$1\n\n')
}
