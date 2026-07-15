type ReferenceMode = 'numeric-brackets' | 'unnumbered'

interface ReferenceSectionOptions {
  mode: ReferenceMode
  referenceStyleId: string
  authorsBackgroundStyleId?: string
  paragraphProperties?: Record<string, string>
  runProperties?: Record<string, string>
}

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function encodeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)).map(match => decodeXml(match[1])).join('').trim()
}

function paragraphStyleId(xml: string): string {
  return xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i)?.[1] || ''
}

function setParagraphStyle(paragraph: string, styleId: string): string {
  const style = `<w:pStyle w:val="${styleId}"/>`
  if (/<w:pStyle\b/i.test(paragraph)) return paragraph.replace(/<w:pStyle\b[^>]*\/?\s*>/i, style)
  if (/<w:pPr\b[^>]*>/i.test(paragraph)) return paragraph.replace(/<w:pPr\b([^>]*)>/i, `<w:pPr$1>${style}`)
  return paragraph.replace(/^(<w:p\b[^>]*>)/i, `$1<w:pPr>${style}</w:pPr>`)
}

function removeDirectNumbering(paragraph: string): string {
  return paragraph
    .replace(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/gi, '')
    .replace(/<w:numPr\b[^>]*\/?\s*>/gi, '')
}

function replaceDirectProperties(xml: string, block: 'pPr' | 'rPr', properties: Record<string, string>): string {
  const expression = new RegExp(`<w:${block}\\b[^>]*>([\\s\\S]*?)<\\/w:${block}>`, 'i')
  const match = xml.match(expression)
  if (!match) return xml
  let content = match[1]
  for (const [tag, replacement] of Object.entries(properties)) {
    content = content
      .replace(new RegExp(`<w:${tag}\\b[^>]*>[\\s\\S]*?<\\/w:${tag}>`, 'gi'), '')
      .replace(new RegExp(`<w:${tag}\\b[^>]*\\/?\\s*>`, 'gi'), '')
    content += replacement
  }
  return xml.replace(expression, `<w:${block}>${content}</w:${block}>`)
}

function applyExactDirectFormatting(paragraph: string, options: ReferenceSectionOptions): string {
  let normalized = options.paragraphProperties
    ? replaceDirectProperties(paragraph, 'pPr', options.paragraphProperties)
    : paragraph
  if (options.runProperties) {
    normalized = normalized.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/gi, run =>
      replaceDirectProperties(run, 'rPr', options.runProperties!),
    )
  }
  return normalized
}

function setVisibleMarker(paragraph: string, marker: string): string {
  let changed = false
  return paragraph.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/gi, (_whole, open: string, raw: string, close: string) => {
    if (changed || !decodeXml(raw).trim()) return `${open}${raw}${close}`
    changed = true
    const text = decodeXml(raw).replace(/^\s*(?:\[\s*\d+\s*\]|\(?\d+\)?[.)])\s*/, '')
    return `${open}${encodeXml(marker + text)}${close}`
  })
}

/**
 * Makes reference numbering deterministic in Microsoft Word. Some official
 * templates hide inherited list numbering in LibreOffice/PDF previews but
 * restore it when Word opens the downloaded file.
 */
export function normalizeReferenceSectionXml(documentXml: string, options: ReferenceSectionOptions): string {
  let inReferences = false
  let referenceNumber = 0

  return documentXml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    const text = paragraphText(paragraph)
    const cleanText = text.replace(/[’‘]/g, "'").replace(/^\s*\d+(?:\.\d+)*[.)]?\s*/, '')

    if (/^(?:references?|bibliography|参考文献)\s*[:：]?$/i.test(cleanText)) {
      inReferences = true
      referenceNumber = 0
      return removeDirectNumbering(paragraph)
    }

    if (/^authors?'?\s+background\s*[:：]?$/i.test(cleanText)) {
      inReferences = false
      const unnumbered = removeDirectNumbering(paragraph)
      return options.authorsBackgroundStyleId ? setParagraphStyle(unnumbered, options.authorsBackgroundStyleId) : unnumbered
    }

    if (!inReferences || !text) return paragraph
    const styleId = paragraphStyleId(paragraph)
    if (/^(?:heading|head)/i.test(styleId) || /^(?:appendix|acknowledg(?:e)?ments?)\b/i.test(cleanText)) {
      inReferences = false
      return paragraph
    }

    referenceNumber += 1
    let normalized = setParagraphStyle(removeDirectNumbering(paragraph), options.referenceStyleId)
    normalized = setVisibleMarker(normalized, options.mode === 'numeric-brackets' ? `[${referenceNumber}] ` : '')
    return applyExactDirectFormatting(normalized, options)
  })
}
