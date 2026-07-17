export type OoxmlBodyElementTag = 'p' | 'tbl'

export interface OoxmlBodyElement {
  start: number
  end: number
  tag: OoxmlBodyElementTag
  xml: string
}

/**
 * Return only paragraphs and tables that are direct children of w:body.
 * Paragraphs can contain nested paragraphs/tables inside Word text boxes, so
 * stopping at the first closing tag would corrupt the resulting DOCX.
 */
export function getTopLevelBodyElements(body: string): OoxmlBodyElement[] {
  const elements: OoxmlBodyElement[] = []
  const stack: string[] = []
  const tagPattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/?[A-Za-z_][\w:.-]*\b[^>]*>/g
  let active: { start: number; tag: OoxmlBodyElementTag; qualifiedName: string } | null = null

  for (const match of body.matchAll(tagPattern)) {
    const token = match[0]
    const start = match.index ?? 0
    if (token.startsWith('<!--') || token.startsWith('<?') || token.startsWith('<!')) continue

    const closing = /^<\//.test(token)
    const selfClosing = /\/\s*>$/.test(token)
    const name = token.match(/^<\/?\s*([^\s/>]+)/)?.[1]
    if (!name) continue

    if (closing) {
      const currentDepth = stack.length
      const openedName = stack.pop()
      if (active && currentDepth === 1 && openedName?.toLowerCase() === active.qualifiedName.toLowerCase()) {
        const end = start + token.length
        elements.push({ start: active.start, end, tag: active.tag, xml: body.slice(active.start, end) })
        active = null
      }
      continue
    }

    const localName = name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name
    const isTopLevelTarget = stack.length === 0 && (localName.toLowerCase() === 'p' || localName.toLowerCase() === 'tbl')
    if (isTopLevelTarget) {
      const tag = localName.toLowerCase() as OoxmlBodyElementTag
      if (selfClosing) {
        const end = start + token.length
        elements.push({ start, end, tag, xml: token })
      } else {
        active = { start, tag, qualifiedName: name }
      }
    }

    if (!selfClosing) stack.push(name)
  }

  return elements
}

export function transformTopLevelBodyElements(
  body: string,
  transformParagraph: (paragraph: string, index: number) => string,
  transformTable: (table: string) => string = table => table,
): string {
  const elements = getTopLevelBodyElements(body)
  if (elements.length === 0) return body

  let cursor = 0
  let paragraphIndex = 0
  let output = ''
  for (const element of elements) {
    output += body.slice(cursor, element.start)
    output += element.tag === 'tbl'
      ? transformTable(element.xml)
      : transformParagraph(element.xml, paragraphIndex++)
    cursor = element.end
  }
  return output + body.slice(cursor)
}
