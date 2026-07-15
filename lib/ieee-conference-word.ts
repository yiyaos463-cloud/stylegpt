import JSZip from 'jszip'
import type { FormattingRules } from './content-based-formatter'
import type { TemplateContentData } from './template-style-generator'
import { makeDocxDirectlyEditable } from './docx-editability'

type Role = 'title' | 'authors' | 'abstract' | 'keywords' | 'heading1' | 'heading2' | 'caption' | 'references' | 'body'

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export const IEEE_CONFERENCE_RULES: FormattingRules = {
  title: { alignment: 'center', fontSize: '24pt', fontFamily: 'Times New Roman', bold: false },
  authors: { alignment: 'center', fontSize: '10pt', fontFamily: 'Times New Roman', bold: false },
  abstract: { fontSize: '9pt', indent: 'first-line', keywordsFormat: 'italic' },
  headings: {
    level1: { alignment: 'center', fontSize: '10pt', bold: false, numbering: 'none' },
    level2: { alignment: 'left', fontSize: '10pt', bold: false, numbering: 'none' },
  },
  body: { alignment: 'justify', fontSize: '10pt', fontFamily: 'Times New Roman', lineSpacing: '0.95', firstLineIndent: '0.51cm', paragraphSpacing: '6pt' },
  references: { style: 'IEEE', hangingIndent: true, order: 'numeric' },
  // IEEEtran keeps the same 18.2 cm x 23.5 cm text area on A4 paper. Compared
  // with Letter, only the side and bottom margins change.
  margins: { top: '1.91cm', bottom: '4.30cm', left: '1.40cm', right: '1.40cm', header: '1.27cm', footer: '1.27cm' },
  // Keep this explicit so the Loop Engineering validator uses the same
  // 4.2 mm inter-column spacing as the IEEE generator and final preview.
  page: { size: 'A4', orientation: 'portrait', columns: 'double', columnGap: '0.42cm' },
}

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function encodeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)).map(match => decodeXml(match[1])).join('').replace(/\s+/g, ' ').trim()
}

function normalized(value: string): string {
  return value.replace(/^(?:\d+(?:\.\d+)*|[IVXLC]+|[A-Z])(?:[.、：:]|\s)+\s*/i, '').replace(/\s+/g, ' ').replace(/[：:。.]+$/, '').trim().toLowerCase()
}

function isIEEEPrimaryHeading(value: string): boolean {
  return /^(?:introduction|literature review|methodology|results?(?: and findings)?|discussion|conclusions?|acknowledg(?:e)?ments?)$/i.test(normalized(value))
}

function semanticRole(text: string, xml: string, index: number, content?: TemplateContentData): Role {
  const value = normalized(text)
  const style = (xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i)?.[1] || '').toLowerCase()
  const numberingLevel = Number(xml.match(/<w:ilvl\b[^>]*w:val="(\d+)"/i)?.[1] || -1)
  const textWithoutHeadingNumber = stripHeadingNumber(text)
  if (/^abstract\s*[\u2014:-]/i.test(text)) return 'abstract'
  if (/^(?:index terms|keywords)\s*[\u2014:-]/i.test(text)) return 'keywords'
  if (/reference|bibliography/.test(style) || /^(?:references|bibliography)$/i.test(value)) return 'references'
  // Captions must win over source heading/list metadata. A previously generated
  // file can still carry Heading 2 + numPr on a figure caption, which must not
  // turn "Figure 1" into an A/B/C subsection on the next pass.
  if (/caption|figure|table|figcaption/.test(style) || /^(?:fig(?:ure)?\.?|table)\s*[\dIVX]+[.:]/i.test(textWithoutHeadingNumber)) return 'caption'
  // IEEE primary section names are authoritative even if the source document
  // incorrectly tagged them as Heading 2 or used a nested list level.
  if (isIEEEPrimaryHeading(text)) return 'heading1'
  if (content) {
    if (value === normalized(content.title || '')) return 'title'
    if ((content.authors || []).some(author => value.includes(normalized(author))) && value.length < 500) return 'authors'
    if (content.abstract && (value === normalized(content.abstract) || (value.length > 30 && normalized(content.abstract).includes(value.replace(/^abstract\s*[\u2014:-]?\s*/i, ''))))) return 'abstract'
    const section = (content.sections || []).find(item => normalized(item.title || '') === value)
    if (section && text.length < 180 && (section.title || '').length < 180) return section.level >= 2 ? 'heading2' : 'heading1'
  }
  // Decimal multilevel prefixes are authoritative: parsers sometimes report
  // "1.1 Methods" as a level-one section even though it is a subsection.
  if (/^\s*\d+(?:\.\d+)+\s*(?:[.\u3001:)]|\s)/.test(text)) return 'heading2'
  if (/^\s*[A-Z]\s*[.\u3001:)]\s+/.test(text)) return 'heading2'
  if (/^\s*(?:[IVXLC]+|\d+)\s*[.\u3001:)]\s+/i.test(text)) return 'heading1'
  if (/heading\s*2|heading2/.test(style) || numberingLevel >= 1) return 'heading2'
  if (/title/.test(style) && !/sub/.test(style)) return 'title'
  if (/author|affiliation/.test(style)) return 'authors'
  if (/abstract/.test(style) || /^abstract\s*[—:-]/i.test(text)) return 'abstract'
  if (/keyword/.test(style) || /^(?:index terms|keywords)\s*[—:-]/i.test(text)) return 'keywords'
  if ((/heading\s*2|heading2/.test(style) || /^[A-Z]\.\s+/.test(text)) && text.length < 180) return 'heading2'
  if ((/heading/.test(style) || /^(?:[IVXLC]+|\d+)\.\s+/.test(text)) && text.length < 180) return 'heading1'
  if (index === 0) return 'title'
  return 'body'
}

function replaceOrAddPPr(paragraph: string, inner: string): string {
  const block = `<w:pPr>${inner}</w:pPr>`
  return /<w:pPr\b/i.test(paragraph)
    ? paragraph.replace(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i, block)
    : paragraph.replace(/^(<w:p\b[^>]*>)/i, `$1${block}`)
}

function semanticRunProperties(inner: string): string {
  const names = ['i', 'iCs', 'u', 'strike', 'vertAlign', 'rtl', 'noProof']
  return names.map(name => inner.match(new RegExp(`<w:${name}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${name}>)`, 'i'))?.[0] || '').join('')
}

function formatRuns(paragraph: string, role: Role): string {
  const size = role === 'title' ? 48 : role === 'abstract' || role === 'keywords' ? 18 : role === 'caption' || role === 'references' ? 16 : 20
  const roleFormatting = role === 'heading1'
    ? '<w:smallCaps/>'
    : role === 'heading2' ? '<w:i/><w:iCs/>' : ''
  return paragraph.replace(/<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/gi, (run, attrs: string, inner: string) => {
    if (!/<w:(?:t|instrText|delText|tab|br)\b/i.test(inner)) return run
    const existing = inner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)
    const semantics = semanticRunProperties(existing?.[1] || '')
    const rPr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${roleFormatting}${semantics}</w:rPr>`
    const next = existing ? inner.replace(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i, rPr) : `${rPr}${inner}`
    return `<w:r${attrs}>${next}</w:r>`
  })
}

function paragraphProperties(role: Role, numbering?: { numId: number; level: 0 | 1; listLevel?: 0 | 1 }): string {
  const common = '<w:widowControl/><w:suppressAutoHyphens/>'
  const numPr = numbering
    ? `<w:numPr><w:ilvl w:val="${numbering.listLevel ?? numbering.level}"/><w:numId w:val="${numbering.numId}"/></w:numPr>`
    : ''
  if (role === 'title') return `${common}<w:keepNext/><w:spacing w:before="120" w:after="240" w:line="288" w:lineRule="auto"/><w:jc w:val="center"/>`
  if (role === 'authors') return `${common}<w:keepNext/><w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>`
  if (role === 'abstract') return `${common}<w:spacing w:before="0" w:after="200" w:line="216" w:lineRule="auto"/><w:ind w:firstLine="272"/><w:jc w:val="both"/>`
  if (role === 'keywords') return `${common}<w:spacing w:before="0" w:after="120" w:line="216" w:lineRule="auto"/><w:ind w:firstLine="272"/><w:jc w:val="both"/>`
  if (role === 'heading1') return `${numPr}<w:outlineLvl w:val="0"/>${common}<w:keepNext/><w:spacing w:before="180" w:after="80"/><w:jc w:val="center"/>`
  if (role === 'heading2') return `${numPr}<w:outlineLvl w:val="1"/>${common}<w:keepNext/><w:spacing w:before="160" w:after="60"/><w:jc w:val="left"/>`
  if (role === 'caption') return `${common}<w:keepNext/><w:spacing w:before="40" w:after="100"/><w:jc w:val="center"/>`
  if (role === 'references') return `${common}<w:spacing w:before="0" w:after="50" w:line="180" w:lineRule="exact"/><w:ind w:left="352" w:hanging="352"/><w:jc w:val="left"/>`
  return `${common}<w:spacing w:before="0" w:after="120" w:line="228" w:lineRule="auto"/><w:ind w:firstLine="289"/><w:jc w:val="both"/>`
}

function runXml(text: string, size: number, options: { italic?: boolean; bold?: boolean; smallCaps?: boolean; superscript?: boolean } = {}): string {
  return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:color w:val="000000"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${options.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>'}${options.italic ? '<w:i/><w:iCs/>' : ''}${options.smallCaps ? '<w:smallCaps/>' : ''}${options.superscript ? '<w:vertAlign w:val="superscript"/>' : ''}</w:rPr><w:t xml:space="preserve">${encodeXml(text)}</w:t></w:r>`
}

function rebuiltParagraph(original: string, text: string, role: Role, numbering?: { numId: number; level: 0 | 1; listLevel?: 0 | 1 }): string {
  const opening = original.match(/^<w:p\b[^>]*>/i)?.[0] || '<w:p>'
  const size = role === 'heading1' || role === 'heading2' ? 20 : role === 'abstract' || role === 'keywords' ? 18 : 20
  return `${opening}<w:pPr>${paragraphProperties(role, numbering)}</w:pPr>${runXml(text, size, { italic: role === 'heading2', smallCaps: role === 'heading1' })}</w:p>`
}

function labeledParagraph(original: string, label: string, value: string, role: 'abstract' | 'keywords'): string {
  const opening = original.match(/^<w:p\b[^>]*>/i)?.[0] || '<w:p>'
  return `${opening}<w:pPr>${paragraphProperties(role)}</w:pPr>${runXml(`${label}—`, 18, { bold: true, italic: true })}${runXml(value.trim(), 18)}</w:p>`
}

function generatedMetadataParagraph(label: 'Abstract' | 'Keywords', value: string): string {
  return `<w:p><w:pPr>${paragraphProperties(label === 'Abstract' ? 'abstract' : 'keywords')}</w:pPr>${runXml(`${label}—`, 18, { bold: true, italic: true })}${runXml(value.trim(), 18)}</w:p>`
}

function referenceParagraph(text: string, numId: number): string {
  const clean = text.replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '')
  return `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>${paragraphProperties('references')}</w:pPr>${runXml(clean, 16)}</w:p>`
}

function withoutReferenceNumber(text: string): string {
  return text.replace(/^\s*(?:\[\s*\d+\s*\]|\(?\d+\)?[.)])\s*/, '').trim()
}

function isAuthorsBackground(text: string): boolean {
  return /^authors?[\u2019']?\s+background\b/i.test(withoutReferenceNumber(text))
}

function referencesBlock(content: TemplateContentData | undefined, numId: number): string {
  return (content?.references || [])
    .filter(entry => Boolean(entry) && !isAuthorsBackground(entry))
    .map(entry => referenceParagraph(entry, numId)).join('')
}

function isAcMetadata(text: string): boolean {
  return /^(?:CCS CONCEPTS|ACM Reference Format|Additional Key Words and Phrases|General Terms|Categories and Subject Descriptors)\b/i.test(text)
    || isAuthorsBackground(text)
    || /^Permission to make digital or hard copies/i.test(text)
    || /^\s*(?:©|Copyright|This work is licensed under|Conference acronym|ACM ISBN|https?:\/\/doi\.org\/10\.1145)/i.test(text)
}

function authorTable(content?: TemplateContentData): string {
  const details: NonNullable<TemplateContentData['authorDetails']> = content?.authorDetails?.length
    ? content.authorDetails
    : (content?.authors || []).map(name => ({ name, affiliationLines: [] as string[], city: '', email: '' }))
  if (!details.length) return ''
  const columnCount = details.length === 1 ? 1 : details.length === 2 ? 2 : 3
  const cellWidth = Math.floor(10320 / columnCount)
  const rows: string[] = []
  for (let index = 0; index < details.length; index += columnCount) {
    const cells = details.slice(index, index + columnCount).map((author, offset) => {
      const authorNumber = index + offset + 1
      const suffix = authorNumber === 1 ? 'st' : authorNumber === 2 ? 'nd' : authorNumber === 3 ? 'rd' : 'th'
      const lines = [
        `<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${runXml(String(authorNumber), 20)}${runXml(suffix, 16, { superscript: true })}${runXml(` ${author.name}`, 20)}</w:p>`,
        ...(author.affiliationLines || []).filter(Boolean).map(line => `<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${runXml(line, 20, { italic: true })}</w:p>`),
        ...(author.city ? [`<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${runXml(author.city, 20)}</w:p>`] : []),
        ...(author.email ? [`<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${runXml(author.email, 20)}</w:p>`] : []),
      ].join('')
      return `<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/><w:tcMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar><w:vAlign w:val="top"/></w:tcPr>${lines}</w:tc>`
    })
    while (cells.length < columnCount) cells.push(`<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`)
    rows.push(`<w:tr>${cells.join('')}</w:tr>`)
  }
  const grid = Array.from({ length: columnCount }, () => `<w:gridCol w:w="${cellWidth}"/>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="10320" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl><w:p><w:pPr><w:spacing w:after="160"/></w:pPr></w:p>`
}

function transformTopLevel(
  body: string,
  transform: (paragraph: string, index: number) => string,
  transformTable: (table: string) => string = table => table,
): string {
  let cursor = 0, index = 0, output = ''
  const opening = /<w:(p|tbl)\b/gi
  while (cursor < body.length) {
    opening.lastIndex = cursor
    const match = opening.exec(body)
    if (!match) return output + body.slice(cursor)
    output += body.slice(cursor, match.index)
    const tag = match[1].toLowerCase()
    const close = new RegExp(`<\\/w:${tag}>`, 'gi'); close.lastIndex = opening.lastIndex
    const end = close.exec(body)
    if (!end) return output + body.slice(match.index)
    const element = body.slice(match.index, end.index + end[0].length)
    output += tag === 'tbl' ? transformTable(element) : transform(element, index++)
    cursor = end.index + end[0].length
  }
  return output
}

const IEEE_A4_PAGE = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="793" w:bottom="2438" w:left="793" w:header="720" w:footer="720" w:gutter="0"/>'

const singleSection = `<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/>${IEEE_A4_PAGE}<w:cols w:num="1" w:space="240"/></w:sectPr></w:pPr></w:p>`

function setFinalGeometry(xml: string): string {
  const geometry = `<w:type w:val="continuous"/>${IEEE_A4_PAGE}<w:cols w:num="2" w:space="240"/><w:docGrid w:linePitch="240"/>`
  const pattern = /<w:(?:type|pgSz|pgMar|cols|docGrid)\b[^>]*(?:\/>|>[\s\S]*?<\/w:(?:type|pgSz|pgMar|cols|docGrid)>)/gi
  const sections = Array.from(xml.matchAll(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi))
  const final = sections.at(-1)
  if (final?.index !== undefined) {
    const replacement = `<w:sectPr${final[1]}>${final[2].replace(pattern, '')}${geometry}</w:sectPr>`
    return xml.slice(0, final.index) + replacement + xml.slice(final.index + final[0].length)
  }
  return xml.replace(/<\/w:body>/i, `<w:sectPr>${geometry}</w:sectPr></w:body>`)
}

function maxNumericAttribute(xml: string, tag: string, attribute: string): number {
  return Math.max(-1, ...Array.from(xml.matchAll(new RegExp(`<w:${tag}\\b[^>]*w:${attribute}="(\\d+)"`, 'gi'))).map(match => Number(match[1])))
}

async function installIEEENumbering(zip: JSZip): Promise<{
  romanNumId: number
  letterAbstractNumId: number
  referenceNumId: number
  nextLetterNumId: number
}> {
  const numberingPart = zip.file('word/numbering.xml')
  let numberingXml = numberingPart
    ? await numberingPart.async('text')
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:numbering>'
  const romanAbstractNumId = maxNumericAttribute(numberingXml, 'abstractNum', 'abstractNumId') + 1
  const letterAbstractNumId = romanAbstractNumId + 1
  const referenceAbstractNumId = romanAbstractNumId + 2
  const romanNumId = maxNumericAttribute(numberingXml, 'num', 'numId') + 1
  const referenceNumId = romanNumId + 1
  const nextLetterNumId = romanNumId + 2
  const romanAbstractDefinition = `<w:abstractNum w:abstractNumId="${romanAbstractNumId}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:suff w:val="space"/><w:lvlText w:val="%1."/><w:lvlJc w:val="center"/><w:pPr><w:ind w:left="0" w:hanging="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:color w:val="000000"/><w:b w:val="0"/><w:bCs w:val="0"/><w:smallCaps/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:lvl></w:abstractNum>`
  const letterAbstractDefinition = `<w:abstractNum w:abstractNumId="${letterAbstractNumId}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:suff w:val="space"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="0" w:hanging="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:color w:val="000000"/><w:b w:val="0"/><w:bCs w:val="0"/><w:i/><w:iCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:lvl></w:abstractNum>`
  const referenceAbstractDefinition = `<w:abstractNum w:abstractNumId="${referenceAbstractNumId}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:suff w:val="space"/><w:lvlText w:val="[%1]"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="352"/></w:tabs><w:ind w:left="352" w:hanging="352"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:color w:val="000000"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:lvl></w:abstractNum>`
  const abstractDefinitions = `${romanAbstractDefinition}${letterAbstractDefinition}${referenceAbstractDefinition}`
  const romanInstance = `<w:num w:numId="${romanNumId}"><w:abstractNumId w:val="${romanAbstractNumId}"/></w:num>`
  const referenceInstance = `<w:num w:numId="${referenceNumId}"><w:abstractNumId w:val="${referenceAbstractNumId}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`
  // OOXML requires every abstractNum to precede every num instance. Word is
  // stricter than LibreOffice here and may repair an interleaved sequence by
  // reconnecting paragraphs to the wrong list definition.
  if (/<w:num\b/i.test(numberingXml)) {
    numberingXml = numberingXml.replace(/<w:num\b/i, `${abstractDefinitions}<w:num`)
  } else {
    numberingXml = numberingXml.replace(/<\/w:numbering>/i, `${abstractDefinitions}</w:numbering>`)
  }
  numberingXml = numberingXml.replace(/<\/w:numbering>/i, `${romanInstance}${referenceInstance}</w:numbering>`)
  zip.file('word/numbering.xml', numberingXml)

  const relsPart = zip.file('word/_rels/document.xml.rels')
  if (relsPart) {
    let rels = await relsPart.async('text')
    if (!/relationships\/numbering/i.test(rels)) {
      const nextRelId = Math.max(0, ...Array.from(rels.matchAll(/Id="rId(\d+)"/gi)).map(match => Number(match[1]))) + 1
      rels = rels.replace(/<\/Relationships>/i, `<Relationship Id="rId${nextRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`)
      zip.file('word/_rels/document.xml.rels', rels)
    }
  }

  const contentTypesPart = zip.file('[Content_Types].xml')
  if (contentTypesPart) {
    let contentTypes = await contentTypesPart.async('text')
    if (!/PartName="\/word\/numbering\.xml"/i.test(contentTypes)) {
      contentTypes = contentTypes.replace(/<\/Types>/i, '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>')
      zip.file('[Content_Types].xml', contentTypes)
    }
  }
  return { romanNumId, letterAbstractNumId, referenceNumId, nextLetterNumId }
}

async function appendLetterNumberingInstances(zip: JSZip, abstractNumId: number, numIds: number[]): Promise<void> {
  if (!numIds.length) return
  const part = zip.file('word/numbering.xml')
  if (!part) return
  let xml = await part.async('text')
  const instances = numIds.map(numId => `<w:num w:numId="${numId}"><w:abstractNumId w:val="${abstractNumId}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')
  xml = xml.replace(/<\/w:numbering>/i, `${instances}</w:numbering>`)
  zip.file('word/numbering.xml', xml)
}

function replaceTableProperty(properties: string, tag: string, replacement: string): string {
  const pattern = new RegExp(`<w:${tag}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${tag}>)`, 'i')
  return pattern.test(properties) ? properties.replace(pattern, replacement) : `${properties}${replacement}`
}

function formatTableRuns(xml: string, bold: boolean): string {
  return xml.replace(/<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/gi, (run, attrs: string, inner: string) => {
    if (!/<w:(?:t|instrText|delText|tab|br)\b/i.test(inner)) return run
    const existing = inner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)
    const semantics = semanticRunProperties(existing?.[1] || '')
    const rPr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="16"/><w:szCs w:val="16"/>${bold ? '<w:b/><w:bCs/>' : ''}${semantics}</w:rPr>`
    const next = existing ? inner.replace(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i, rPr) : `${rPr}${inner}`
    return `<w:r${attrs}>${next}</w:r>`
  })
}

function formatIEEEParagraphInTable(paragraph: string, header: boolean): string {
  const properties = `<w:widowControl/><w:spacing w:before="0" w:after="20" w:line="200" w:lineRule="exact"/><w:jc w:val="${header ? 'center' : 'left'}"/>`
  return formatTableRuns(replaceOrAddPPr(paragraph, properties), header)
}

function scaleTableToColumn(table: string): string {
  const widths = Array.from(table.matchAll(/<w:gridCol\b[^>]*w:w="(\d+)"[^>]*\/>/gi)).map(match => Number(match[1]))
  const originalWidth = widths.reduce((sum, width) => sum + width, 0)
  if (!originalWidth) return table
  const rows = Array.from(table.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi)).map(match => match[0])
  const rowCells = rows.map(row => Array.from(row.matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi)).map(match => match[0]))
  const isSimpleGrid = rowCells.length > 0 && rowCells.every(cells => cells.length === widths.length && cells.every(cell => !/<w:gridSpan\b/i.test(cell)))
  let columnWidths: number[]
  if (isSimpleGrid) {
    // Estimate a compact readable width from the longest value in each
    // column. Short numeric columns stay narrow; narrative columns receive
    // more room, up to the IEEE column boundary.
    const desired = widths.map((_, columnIndex) => {
      const longest = Math.max(4, ...rowCells.map(cells => paragraphText(cells[columnIndex]).length))
      return Math.min(2600, Math.max(720, longest * 68 + 300))
    })
    const desiredTotal = desired.reduce((sum, width) => sum + width, 0)
    if (desiredTotal <= 5040) {
      columnWidths = desired
    } else {
      const flexibleTotal = desired.reduce((sum, width) => sum + Math.max(0, width - 720), 0)
      const availableFlexible = 5040 - desired.length * 720
      columnWidths = desired.map(width => 720 + Math.round(Math.max(0, width - 720) * availableFlexible / Math.max(1, flexibleTotal)))
      columnWidths[columnWidths.length - 1] += 5040 - columnWidths.reduce((sum, width) => sum + width, 0)
    }
  } else {
    const scale = 5040 / originalWidth
    columnWidths = widths.map(width => Math.max(1, Math.round(width * scale)))
  }
  let gridIndex = 0
  let output = table.replace(/(<w:gridCol\b[^>]*w:w=")\d+("[^>]*\/>)/gi, (_match, prefix: string, suffix: string) => `${prefix}${columnWidths[gridIndex++]}${suffix}`)
  if (isSimpleGrid) {
    output = output.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi, row => {
      let cellIndex = 0
      return row.replace(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi, cell => cell.replace(/(<w:tcW\b[^>]*w:w=")\d+("[^>]*w:type="dxa"[^>]*\/>)/i, `$1${columnWidths[cellIndex++]}$2`))
    })
  } else {
    const scale = 5040 / originalWidth
    output = output.replace(/(<w:tcW\b[^>]*w:w=")\d+("[^>]*w:type="dxa"[^>]*\/>)/gi, (match, prefix: string, suffix: string) => {
      const width = Number(match.match(/w:w="(\d+)"/i)?.[1] || 0)
      return `${prefix}${Math.max(1, Math.round(width * scale))}${suffix}`
    })
  }
  return output
}

function formatIEEETable(table: string): string {
  let output = scaleTableToColumn(table).replace(/<w:trHeight\b[^>]*\/>/gi, '')
  const tableWidth = Array.from(output.matchAll(/<w:gridCol\b[^>]*w:w="(\d+)"[^>]*\/>/gi)).reduce((sum, match) => sum + Number(match[1]), 0) || 5040
  const tblPrMatch = output.match(/<w:tblPr\b[^>]*>([\s\S]*?)<\/w:tblPr>/i)
  let tblPr = tblPrMatch?.[1] || ''
  tblPr = replaceTableProperty(tblPr, 'tblW', `<w:tblW w:w="${tableWidth}" w:type="dxa"/>`)
  tblPr = replaceTableProperty(tblPr, 'jc', '<w:jc w:val="center"/>')
  tblPr = replaceTableProperty(tblPr, 'tblLayout', '<w:tblLayout w:type="fixed"/>')
  tblPr = replaceTableProperty(tblPr, 'tblCellMar', '<w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar>')
  const tblPrBlock = `<w:tblPr>${tblPr}</w:tblPr>`
  output = tblPrMatch ? output.replace(tblPrMatch[0], tblPrBlock) : output.replace(/^(<w:tbl\b[^>]*>)/i, `$1${tblPrBlock}`)
  output = output.replace(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi, cell => {
    const tcPrMatch = cell.match(/<w:tcPr\b[^>]*>([\s\S]*?)<\/w:tcPr>/i)
    let tcPr = (tcPrMatch?.[1] || '').replace(/<w:tcMar\b[^>]*(?:\/>|>[\s\S]*?<\/w:tcMar>)/gi, '')
    tcPr = replaceTableProperty(tcPr, 'vAlign', '<w:vAlign w:val="center"/>')
    const tcPrBlock = `<w:tcPr>${tcPr}</w:tcPr>`
    return tcPrMatch ? cell.replace(tcPrMatch[0], tcPrBlock) : cell.replace(/^(<w:tc\b[^>]*>)/i, `$1${tcPrBlock}`)
  })
  let rowIndex = 0
  return output.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi, row => {
    const header = rowIndex++ === 0
    return row.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => formatIEEEParagraphInTable(paragraph, header))
  })
}

function stripHeadingNumber(text: string): string {
  let clean = text.trim()
  for (let index = 0; index < 4; index += 1) {
    const next = clean.replace(/^(?:(?:[IVXLC]+|[A-Z])\s*[.\u3001:)]|\d+(?:\.\d+)*\s*(?:[.\u3001:)]|(?=\s)))\s*/i, '')
    if (next === clean) break
    clean = next
  }
  return clean
}

export async function applyIEEEConferenceFormattingToDocx(source: File, content?: TemplateContentData): Promise<Blob> {
  const zip = await JSZip.loadAsync(await source.arrayBuffer())
  const { romanNumId, letterAbstractNumId, referenceNumId, nextLetterNumId } = await installIEEENumbering(zip)
  const part = zip.file('word/document.xml')
  if (!part) throw new Error('原 Word 文档缺少 document.xml')
  const xml = await part.async('text')
  const bodyMatch = xml.match(/(<w:body\b[^>]*>)([\s\S]*?)(<\/w:body>)/i)
  if (!bodyMatch) throw new Error('原 Word 文档正文结构无效')
  let references = false, frontMatter = true, breakInserted = false, authorsInserted = false
  let seenAbstract = false, seenKeywords = false, skippingAcMetadata = false
  let currentLetterNumId: number | undefined
  let availableLetterNumId = nextLetterNumId
  const letterNumIds: number[] = []
  const startLetterSequence = () => {
    currentLetterNumId = availableLetterNumId++
    letterNumIds.push(currentLetterNumId)
    return currentLetterNumId
  }
  const hasDetailedAuthors = Boolean(content?.authorDetails?.some(author => (author.affiliationLines?.length || author.city || author.email)))
  const transformed = transformTopLevel(bodyMatch[2], (paragraph, index) => {
    const text = paragraphText(paragraph)
    if (!text) {
      // A drawing-only paragraph must not inherit the source document's body
      // indentation. Center it within the IEEE column while retaining the
      // original drawing relationship and dimensions.
      return /<w:(?:drawing|pict|object)\b/i.test(paragraph)
        ? replaceOrAddPPr(paragraph, '<w:keepNext/><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/>')
        : paragraph
    }
    if (references) return ''
    let role = semanticRole(text, paragraph, index, content)
    if (isAcMetadata(text)) {
      skippingAcMetadata = true
      return ''
    }
    if (skippingAcMetadata) {
      if (role === 'heading1' || role === 'heading2') skippingAcMetadata = false
      else return ''
    }
    const referenceHeading = role === 'references' && !references
    if (referenceHeading) references = true
    if (frontMatter && index > 0 && role === 'body') role = 'authors'
    let metadataPrefix = ''
    if (role === 'abstract') {
      if (seenAbstract) return ''
      seenAbstract = true
    } else if (role === 'keywords') {
      if (!seenAbstract && content?.abstract?.trim()) {
        metadataPrefix += generatedMetadataParagraph('Abstract', content.abstract)
        seenAbstract = true
      }
      if (seenKeywords) return ''
      seenKeywords = true
    } else if (role === 'heading1' || role === 'heading2' || referenceHeading) {
      if (!seenAbstract && content?.abstract?.trim()) {
        metadataPrefix += generatedMetadataParagraph('Abstract', content.abstract)
        seenAbstract = true
      }
      if (!seenKeywords && content?.keywords?.length) {
        metadataPrefix += generatedMetadataParagraph('Keywords', content.keywords.join(', '))
        seenKeywords = true
      }
    }
    if (role === 'abstract' || role === 'keywords' || role === 'heading1' || role === 'heading2' || metadataPrefix) frontMatter = false
    const shouldBreak = !breakInserted && !frontMatter && role !== 'title' && role !== 'authors'
    if (shouldBreak) breakInserted = true
    const outputRole: Role = referenceHeading ? 'heading1' : role
    if (role === 'authors') {
      const isKnownAuthorLine = (content?.authors || []).some(author => normalized(text).includes(normalized(author)))
      if (!authorsInserted) {
        authorsInserted = true
        const table = authorTable(content)
        if (table) return table
      }
      if (hasDetailedAuthors || isKnownAuthorLine) return ''
    }
    let formatted: string
    if (role === 'abstract') {
      const value = text.replace(/^abstract\s*[\u2014:-]?\s*/i, '')
      formatted = labeledParagraph(paragraph, 'Abstract', value, 'abstract')
    } else if (role === 'keywords') {
      const value = text.replace(/^(?:index terms|keywords)\s*[\u2014:-]?\s*/i, '')
      formatted = labeledParagraph(paragraph, 'Keywords', value, 'keywords')
    } else if (outputRole === 'heading1') {
      const isUnnumbered = referenceHeading || /acknowledg|appendix/i.test(text)
      const clean = stripHeadingNumber(text).toUpperCase()
      if (!isUnnumbered) startLetterSequence()
      formatted = rebuiltParagraph(paragraph, clean, 'heading1', isUnnumbered ? undefined : { numId: romanNumId, level: 0, listLevel: 0 })
    } else if (outputRole === 'heading2') {
      const clean = stripHeadingNumber(text)
      formatted = rebuiltParagraph(paragraph, clean, 'heading2', { numId: currentLetterNumId ?? startLetterSequence(), level: 1, listLevel: 0 })
    } else {
      formatted = formatRuns(replaceOrAddPPr(paragraph, paragraphProperties(outputRole)), outputRole)
    }
    if (referenceHeading) formatted += referencesBlock(content, referenceNumId)
    return `${shouldBreak ? singleSection : ''}${metadataPrefix}${formatted}`
  }, table => (references || skippingAcMetadata) ? '' : formatIEEETable(table))
  let output = xml.replace(bodyMatch[0], `${bodyMatch[1]}${transformed}${bodyMatch[3]}`)
  output = setFinalGeometry(output)
  zip.file('word/document.xml', output)
  await appendLetterNumberingInstances(zip, letterAbstractNumId, letterNumIds)
  await makeDocxDirectlyEditable(zip)
  return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME, compression: 'DEFLATE' })
}
