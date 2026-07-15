import JSZip from 'jszip'
import { makeDocxDirectlyEditable } from './docx-editability'

export interface DocumentFormatSettings {
  fontSize: number
  fontFamily: string
  isBold: boolean
  isItalic: boolean
  isUnderline: boolean
  textAlign: 'left' | 'center' | 'right' | 'justify'
  lineSpacing: number
  paragraphSpacing: number
  indentLevel: number
  textColor: string
  backgroundColor: string
  headingLevel: number
  pageMarginTop: number
  pageMarginBottom: number
  pageMarginLeft: number
  pageMarginRight: number
}

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function replaceOrAppendProperty(properties: string, tag: string, replacement: string): string {
  const expression = new RegExp(`<w:${tag}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${tag}>)`, 'i')
  const existing = properties.match(expression)?.[0]
  if (!existing) return `${properties}${replacement}`

  // Paragraph properties such as spacing/indent can contain unrelated settings.
  // Merge the attributes the user changed instead of discarding the others.
  if (existing.endsWith('/>') && replacement.endsWith('/>')) {
    let merged = existing
    for (const attribute of replacement.matchAll(/\s([\w:]+)="([^"]*)"/g)) {
      const [, name, value] = attribute
      const attributeExpression = new RegExp(`(\\s${name}=")[^"]*(")`, 'i')
      merged = attributeExpression.test(merged)
        ? merged.replace(attributeExpression, `$1${value}$2`)
        : merged.replace(/\/>$/, ` ${name}="${value}"/>`)
    }
    return properties.replace(expression, merged)
  }

  return properties.replace(expression, replacement)
}

function updatePropertyBlock(xml: string, block: 'pPr' | 'rPr', properties: string[]): string {
  const expression = new RegExp(`<w:${block}\\b[^>]*>([\\s\\S]*?)<\\/w:${block}>`, 'i')
  const match = xml.match(expression)
  let content = match?.[1] || ''

  for (const [tag, replacement] of properties.map(property => {
    const tagName = property.match(/^<w:([A-Za-z0-9]+)/)?.[1]
    return [tagName || '', property] as const
  })) {
    if (tag) content = replaceOrAppendProperty(content, tag, replacement)
  }

  const propertyBlock = `<w:${block}>${content}</w:${block}>`
  if (match) return xml.replace(expression, propertyBlock)

  return xml.replace(/^(<w:(?:p|r)\b[^>]*>)/i, `$1${propertyBlock}`)
}

function normalizeHex(color: string): string {
  const normalized = color.replace('#', '').toUpperCase()
  return /^[0-9A-F]{6}$/.test(normalized) ? normalized : '000000'
}

function wordHighlight(color: string): string {
  const highlights: Record<string, string> = {
    FFFF00: 'yellow',
    '90EE90': 'green',
    ADD8E6: 'cyan',
    FFB6C1: 'magenta',
  }
  return highlights[normalizeHex(color)] || 'none'
}

function formatDocumentXml(xml: string, settings: Partial<DocumentFormatSettings>): string {
  const alignment = settings.textAlign === 'justify' ? 'both' : settings.textAlign
  const line = settings.lineSpacing === undefined ? undefined : Math.max(1, Math.round(settings.lineSpacing * 240))
  const after = settings.paragraphSpacing === undefined ? undefined : Math.max(0, Math.round(settings.paragraphSpacing * 20))
  const leftIndent = settings.indentLevel === undefined ? undefined : Math.max(0, Math.round(settings.indentLevel * 720))
  const font = settings.fontFamily ? escapeXmlAttribute(settings.fontFamily) : undefined
  const size = settings.fontSize === undefined ? undefined : Math.max(2, Math.round(settings.fontSize * 2))
  const headingStyle = settings.headingLevel && settings.headingLevel > 0
    ? `<w:pStyle w:val="Heading${Math.min(4, settings.headingLevel)}"/>`
    : undefined

  const paragraphProperties = [
    ...(headingStyle ? [headingStyle] : []),
    ...(alignment ? [`<w:jc w:val="${alignment}"/>`] : []),
    ...(line !== undefined || after !== undefined
      ? [`<w:spacing${line !== undefined ? ` w:line="${line}" w:lineRule="auto"` : ''}${after !== undefined ? ` w:after="${after}"` : ''}/>`]
      : []),
    ...(leftIndent !== undefined ? [`<w:ind w:left="${leftIndent}"/>`] : []),
  ]

  const runProperties = [
    ...(font ? [`<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>`] : []),
    ...(size !== undefined ? [`<w:sz w:val="${size}"/>`, `<w:szCs w:val="${size}"/>`] : []),
    ...(settings.isBold !== undefined ? [
      `<w:b w:val="${settings.isBold ? '1' : '0'}"/>`,
      `<w:bCs w:val="${settings.isBold ? '1' : '0'}"/>`,
    ] : []),
    ...(settings.isItalic !== undefined ? [
      `<w:i w:val="${settings.isItalic ? '1' : '0'}"/>`,
      `<w:iCs w:val="${settings.isItalic ? '1' : '0'}"/>`,
    ] : []),
    ...(settings.isUnderline !== undefined ? [`<w:u w:val="${settings.isUnderline ? 'single' : 'none'}"/>`] : []),
    ...(settings.textColor ? [`<w:color w:val="${normalizeHex(settings.textColor)}"/>`] : []),
    ...(settings.backgroundColor ? [`<w:highlight w:val="${wordHighlight(settings.backgroundColor)}"/>`] : []),
  ]

  return xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    let formatted = updatePropertyBlock(paragraph, 'pPr', paragraphProperties)
    formatted = formatted.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/gi, run =>
      updatePropertyBlock(run, 'rPr', runProperties)
    )
    return formatted
  })
}

/** Apply the preview toolbar settings as direct formatting to every paragraph/run. */
export async function applyFormattingToDocx(
  source: Blob,
  settings: Partial<DocumentFormatSettings>,
): Promise<Blob> {
  const zip = await JSZip.loadAsync(await source.arrayBuffer())
  const documentPart = zip.file('word/document.xml')
  if (!documentPart) throw new Error('Word 文档结构无效：缺少 document.xml')

  const documentXml = await documentPart.async('text')
  zip.file('word/document.xml', formatDocumentXml(documentXml, settings))

  return zip.generateAsync({
    type: 'blob',
    mimeType: WORD_MIME,
    compression: 'DEFLATE',
  })
}

type HtmlRunStyle = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  font?: string
  size?: number
  color?: string
  highlight?: boolean
}

function cssHex(value: string): string | undefined {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.slice(1).toUpperCase()
  const rgb = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  return rgb ? rgb.slice(1, 4).map(part => Number(part).toString(16).padStart(2, '0')).join('').toUpperCase() : undefined
}

function cssHalfPoints(value: string): number | undefined {
  const match = value.match(/([\d.]+)\s*(pt|px)/i)
  if (!match) return undefined
  return Math.round(Number(match[1]) * (match[2].toLowerCase() === 'px' ? 0.75 : 1) * 2)
}

function editorRuns(node: Node, baseRPr: string, inherited: HtmlRunStyle = {}): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.textContent || ''
    if (!value) return ''
    const properties = [
      inherited.font ? `<w:rFonts w:ascii="${escapeXmlAttribute(inherited.font)}" w:hAnsi="${escapeXmlAttribute(inherited.font)}" w:eastAsia="${escapeXmlAttribute(inherited.font)}"/>` : '',
      inherited.size ? `<w:sz w:val="${inherited.size}"/><w:szCs w:val="${inherited.size}"/>` : '',
      inherited.bold ? '<w:b/><w:bCs/>' : '',
      inherited.italic ? '<w:i/><w:iCs/>' : '',
      inherited.underline ? '<w:u w:val="single"/>' : '',
      inherited.color ? `<w:color w:val="${inherited.color}"/>` : '',
      inherited.highlight ? '<w:highlight w:val="yellow"/>' : '',
    ].join('')
    const text = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return `<w:r><w:rPr>${baseRPr}${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
  }
  if (!(node instanceof HTMLElement)) return ''
  const tag = node.tagName.toLowerCase()
  if (tag === 'br') return '<w:r><w:br/></w:r>'
  const style: HtmlRunStyle = {
    bold: inherited.bold || tag === 'b' || tag === 'strong' || /bold|[6-9]00/.test(node.style.fontWeight),
    italic: inherited.italic || tag === 'i' || tag === 'em' || node.style.fontStyle === 'italic',
    underline: inherited.underline || tag === 'u' || node.style.textDecoration.includes('underline'),
    font: node.style.fontFamily?.replace(/["']/g, '') || node.getAttribute('face') || inherited.font,
    size: cssHalfPoints(node.style.fontSize) || inherited.size,
    color: cssHex(node.style.color || node.getAttribute('color') || '') || inherited.color,
    highlight: inherited.highlight || Boolean(cssHex(node.style.backgroundColor)),
  }
  return Array.from(node.childNodes).map(child => editorRuns(child, baseRPr, style)).join('')
}

function applyEditorBlockToParagraph(paragraph: string, block: HTMLElement): string {
  const pPrMatch = paragraph.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/i)
  let pPr = pPrMatch?.[0] || '<w:pPr></w:pPr>'
  const paragraphProperties: string[] = []
  if (block.style.textAlign) {
    const value = block.style.textAlign === 'justify' ? 'both' : block.style.textAlign
    paragraphProperties.push(`<w:jc w:val="${value}"/>`)
  }
  if (block.style.lineHeight || block.style.marginBottom) {
    const line = Number.parseFloat(block.style.lineHeight)
    const after = cssHalfPoints(block.style.marginBottom)
    paragraphProperties.push(`<w:spacing${Number.isFinite(line) ? ` w:line="${Math.round(line * 240)}" w:lineRule="auto"` : ''}${after ? ` w:after="${after * 10}"` : ''}/>`)
  }
  if (block.style.marginLeft) {
    const left = cssHalfPoints(block.style.marginLeft)
    if (left) paragraphProperties.push(`<w:ind w:left="${left * 10}"/>`)
  }
  if (paragraphProperties.length) pPr = updatePropertyBlock(pPr, 'pPr', paragraphProperties)

  const baseRPr = paragraph.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || ''
  // Mammoth can display drawings in the browser, but rebuilding a paragraph
  // from HTML cannot recreate the original image relationship/geometry. Keep
  // every non-text drawing/object run from the source package byte-for-byte.
  const preservedObjects = Array.from(paragraph.matchAll(/<w:r\b[^>]*>[\s\S]*?<w:(?:drawing|pict|object)\b[\s\S]*?<\/w:r>/gi))
    .map(match => match[0]).join('')
  const runs = Array.from(block.childNodes).map(node => editorRuns(node, baseRPr)).join('') + preservedObjects || '<w:r><w:t></w:t></w:r>'
  const opening = paragraph.match(/^<w:p\b[^>]*>/i)?.[0] || '<w:p>'
  return `${opening}${pPr}${runs}</w:p>`
}

function transformBodyParagraphs(body: string, transform: (paragraph: string) => string): string {
  let cursor = 0
  let output = ''
  const opening = /<w:(p|tbl)\b/gi
  while (cursor < body.length) {
    opening.lastIndex = cursor
    const match = opening.exec(body)
    if (!match) return output + body.slice(cursor)
    output += body.slice(cursor, match.index)
    const tag = match[1].toLowerCase()
    const close = new RegExp(`<\\/w:${tag}>`, 'gi')
    close.lastIndex = opening.lastIndex
    const end = close.exec(body)
    if (!end) return output + body.slice(match.index)
    const element = body.slice(match.index, end.index + end[0].length)
    output += tag === 'tbl' ? element : transform(element)
    cursor = end.index + end[0].length
  }
  return output
}

/**
 * Writes online-editor text and selection formatting back into the existing DOCX
 * package. The original template styles, sections, headers, footers and columns stay intact.
 */
export async function applyEditorHtmlToDocx(
  source: Blob,
  editorHtml: string,
  pageMargins?: Pick<DocumentFormatSettings, 'pageMarginTop' | 'pageMarginBottom' | 'pageMarginLeft' | 'pageMarginRight'>,
): Promise<Blob> {
  const parsed = new DOMParser().parseFromString(`<main>${editorHtml}</main>`, 'text/html')
  const blocks = Array.from(parsed.querySelectorAll<HTMLElement>('main > h1, main > h2, main > h3, main > h4, main > p, main > div, main > blockquote, main > ul > li, main > ol > li'))
    .filter(block => Boolean(block.textContent?.trim()) || block.dataset.sourceIndex !== undefined)
  if (blocks.length === 0) throw new Error('编辑器中没有可保存的文档内容')

  const zip = await JSZip.loadAsync(await source.arrayBuffer())
  const part = zip.file('word/document.xml')
  if (!part) throw new Error('Word 文档结构无效')
  const xml = await part.async('text')
  const bodyMatch = xml.match(/(<w:body\b[^>]*>)([\s\S]*?)(<\/w:body>)/i)
  if (!bodyMatch) throw new Error('Word 文档正文结构无效')

  const indexedBlocks = new Map<number, HTMLElement>()
  for (const block of blocks) {
    const index = Number(block.dataset.sourceIndex)
    if (Number.isInteger(index) && index >= 0) indexedBlocks.set(index, block)
  }
  let blockIndex = 0
  let sourceIndex = 0
  const body = transformBodyParagraphs(bodyMatch[2], paragraph => {
    if (!/<w:t\b/i.test(paragraph)) return paragraph
    const usesStableIndexes = indexedBlocks.size > 0
    const block = usesStableIndexes ? indexedBlocks.get(sourceIndex) : blocks[blockIndex++]
    sourceIndex += 1
    return block ? applyEditorBlockToParagraph(paragraph, block) : (usesStableIndexes ? '' : paragraph)
  })
  let updatedXml = xml.replace(bodyMatch[0], `${bodyMatch[1]}${body}${bodyMatch[3]}`)
  if (pageMargins) {
    const values = {
      top: Math.max(0, Math.round(pageMargins.pageMarginTop * 567)),
      bottom: Math.max(0, Math.round(pageMargins.pageMarginBottom * 567)),
      left: Math.max(0, Math.round(pageMargins.pageMarginLeft * 567)),
      right: Math.max(0, Math.round(pageMargins.pageMarginRight * 567)),
    }
    updatedXml = updatedXml.replace(/<w:pgMar\b[^>]*\/?\s*>/gi, tag => {
      let next = tag
      for (const [name, value] of Object.entries(values)) {
        const attribute = new RegExp(`(w:${name}=")[^"]*(")`, 'i')
        next = attribute.test(next)
          ? next.replace(attribute, `$1${value}$2`)
          : next.replace(/\/?\s*>$/, ` w:${name}="${value}"/>`)
      }
      return next
    })
  }
  zip.file('word/document.xml', updatedXml)
  await makeDocxDirectlyEditable(zip)
  return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME, compression: 'DEFLATE' })
}
