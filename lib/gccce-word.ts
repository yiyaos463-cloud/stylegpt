import JSZip from 'jszip'

import type { FormattingRules } from './content-based-formatter'
import type { TemplateContentData } from './template-style-generator'
import { generateFromTemplatePreservingFormat } from './template-based-docx-generator'
import { GCCCE_EN_TEMPLATE_BASE64 } from './builtin-templates/gccce-templates'
import { normalizeReferenceSectionXml } from './reference-section-normalizer'

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const GCCCE_DERIVED_STYLES = `
<w:style w:type="paragraph" w:customStyle="1" w:styleId="GCCCEReferenceExact">
  <w:name w:val="GCCCE Reference Exact"/><w:basedOn w:val="MainText"/>
  <w:pPr><w:ind w:left="360" w:hanging="360"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="GCCCETableContentsExact">
  <w:name w:val="GCCCE Table Contents Exact"/><w:basedOn w:val="TableContents"/>
  <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="GCCCETableHeadingExact">
  <w:name w:val="GCCCE Table Heading Exact"/><w:basedOn w:val="TableHeading"/>
  <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:b/><w:bCs/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="GCCCECaptionExact">
  <w:name w:val="GCCCE Caption Exact"/><w:basedOn w:val="Figurecaptions"/>
  <w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>`

function createTemplateFile(): File {
  const bytes = Buffer.from(GCCCE_EN_TEMPLATE_BASE64, 'base64')
  return new File([bytes], 'GCCCE2026_English.docx', { type: WORD_MIME })
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)).map(match => match[1]).join('').replace(/&amp;/g, '&').trim()
}

function removeBlindReviewContent(documentXml: string): string {
  let removeAcknowledgements = false
  return documentXml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    if (/w:val="(?:AuthorAffiliation|AuthorEmail)"/i.test(paragraph)) return ''
    const text = paragraphText(paragraph).replace(/^\d+(?:\.\d+)*[.、]?\s*/, '')
    if (/^(?:acknowledg(?:e)?ments?|致谢|致謝)\s*[:：]?$/i.test(text)) {
      removeAcknowledgements = true
      return ''
    }
    if (removeAcknowledgements && /w:val="HeadingFirstLevel"/i.test(paragraph)) removeAcknowledgements = false
    return removeAcknowledgements ? '' : paragraph
  })
}

function emphasizeLabels(documentXml: string): string {
  return documentXml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    const isAbstract = /w:val="AbstractText"/i.test(paragraph)
    const isKeywords = /w:val="Keywords1"/i.test(paragraph)
    if (!isAbstract && !isKeywords) return paragraph
    const labelPattern = isAbstract ? /^(?:【摘要】|Abstract:)\s*/i : /^(?:【关键词】|【關鍵詞】|Keywords?:)\s*/i
    let done = false
    return paragraph.replace(/<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/gi, (run, attrs: string, inner: string) => {
      if (done) return run
      const textMatch = inner.match(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/i)
      const labelMatch = textMatch?.[2].match(labelPattern)
      if (!textMatch || !labelMatch) return run
      done = true
      const label = labelMatch[0]
      const rest = textMatch[2].slice(label.length)
      const existingRPr = inner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || ''
      const afterText = inner.slice((textMatch.index || 0) + textMatch[0].length)
      const boldRPr = `<w:rPr>${existingRPr}<w:b/><w:bCs/></w:rPr>`
      const regularRPr = existingRPr ? `<w:rPr>${existingRPr.replace(/<w:b(?:Cs)?\b[^>]*\/?\s*>/gi, '')}</w:rPr>` : ''
      const labelRun = `<w:r${attrs}>${boldRPr}<w:t xml:space="preserve">${label}</w:t></w:r>`
      const restRun = rest || afterText ? `<w:r${attrs}>${regularRPr}${rest ? `${textMatch[1]}${rest}${textMatch[3]}` : ''}${afterText}</w:r>` : ''
      return labelRun + restRun
    })
  })
}

function italicizeCaptionLabels(documentXml: string): string {
  return documentXml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    if (!/w:val="Figurecaptions"/i.test(paragraph)) return paragraph
    let done = false
    return paragraph.replace(/<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/gi, (run, attrs: string, inner: string) => {
      if (done) return run
      const textMatch = inner.match(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/i)
      const labelMatch = textMatch?.[2].match(/^((?:Table|Figure|表|图)\s*\d+[.:：.]?\s*)/i)
      if (!textMatch || !labelMatch) return run
      done = true
      const label = labelMatch[1]
      const rest = textMatch[2].slice(label.length)
      const existingRPr = inner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || ''
      const afterText = inner.slice((textMatch.index || 0) + textMatch[0].length)
      const italicRPr = `<w:rPr>${existingRPr}<w:i/><w:iCs/></w:rPr>`
      const regularRPr = existingRPr ? `<w:rPr>${existingRPr.replace(/<w:i(?:Cs)?\b[^>]*\/?\s*>/gi, '')}</w:rPr>` : ''
      const labelRun = `<w:r${attrs}>${italicRPr}<w:t xml:space="preserve">${label}</w:t></w:r>`
      const restRun = rest || afterText ? `<w:r${attrs}>${regularRPr}${rest ? `${textMatch[1]}${rest}${textMatch[3]}` : ''}${afterText}</w:r>` : ''
      return labelRun + restRun
    })
  })
}

async function installOfficialHeaderAndBlindReview(blob: Blob, template: File): Promise<Blob> {
  const [zip, templateZip] = await Promise.all([
    JSZip.loadAsync(await blob.arrayBuffer()),
    JSZip.loadAsync(await template.arrayBuffer()),
  ])
  const documentPart = zip.file('word/document.xml')
  const templateDocumentPart = templateZip.file('word/document.xml')
  const templateRelsPart = templateZip.file('word/_rels/document.xml.rels')
  if (!documentPart || !templateDocumentPart || !templateRelsPart) return blob

  let documentXml = normalizeReferenceSectionXml(await documentPart.async('text'), {
    mode: 'unnumbered',
    referenceStyleId: 'GCCCEReferenceExact',
    authorsBackgroundStyleId: 'HeadingFirstLevel',
    paragraphProperties: {
      // Use the classic Word-compatible `left` attribute and remove every
      // inherited first-line indent/tab stop from the source paragraph.
      ind: '<w:ind w:left="360" w:hanging="360"/>',
      spacing: '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>',
      jc: '<w:jc w:val="left"/>',
      tabs: '',
    },
    runProperties: {
      rFonts: '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>',
      sz: '<w:sz w:val="20"/>',
      szCs: '<w:szCs w:val="20"/>',
    },
  })
  documentXml = italicizeCaptionLabels(emphasizeLabels(removeBlindReviewContent(documentXml)))
  const templateDocumentXml = await templateDocumentPart.async('text')
  const templateRels = await templateRelsPart.async('text')
  const templateHeaderId = templateDocumentXml.match(/<w:headerReference\b[^>]*r:id="([^"]+)"/i)?.[1]
  const headerTarget = templateHeaderId
    ? templateRels.match(new RegExp(`<Relationship\\b[^>]*Id="${templateHeaderId}"[^>]*Target="([^"]+)"`, 'i'))?.[1]
    : undefined
  const headerPath = headerTarget ? `word/${headerTarget.replace(/^\/?word\//, '')}` : undefined

  for (const path of Object.keys(zip.files)) {
    if (/^word\/(?:header|footer)\d+\.xml$/i.test(path) || /^word\/_rels\/(?:header|footer)\d+\.xml\.rels$/i.test(path)) zip.remove(path)
  }
  let rels = await zip.file('word/_rels/document.xml.rels')!.async('text')
  rels = rels.replace(/<Relationship\b[^>]*Type="[^"]*\/(?:header|footer)"[^>]*\/>/gi, '')
  let types = await zip.file('[Content_Types].xml')!.async('text')
  types = types.replace(/<Override\b[^>]*PartName="\/word\/(?:header|footer)\d+\.xml"[^>]*\/>/gi, '')

  documentXml = documentXml.replace(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi, (_whole, attrs: string, inner: string) => {
    const cleaned = inner.replace(/<w:(?:headerReference|footerReference|titlePg)\b[^>]*\/?\s*>/gi, '')
    return `<w:sectPr${attrs}>${cleaned}</w:sectPr>`
  })

  if (headerPath && templateZip.file(headerPath)) {
    const nextId = Math.max(0, ...Array.from(rels.matchAll(/\bId="rId(\d+)"/gi)).map(match => Number(match[1]))) + 1
    const newId = `rId${nextId}`
    zip.file('word/header1.xml', await templateZip.file(headerPath)!.async('uint8array'))
    const headerRelsPath = headerPath.replace(/^word\//, 'word/_rels/') + '.rels'
    if (templateZip.file(headerRelsPath)) zip.file('word/_rels/header1.xml.rels', await templateZip.file(headerRelsPath)!.async('uint8array'))
    rels = rels.replace(/<\/Relationships>/i, `<Relationship Id="${newId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>`)
    types = types.replace(/<\/Types>/i, '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>')
    documentXml = documentXml.replace(/<w:sectPr\b([^>]*)>/gi, `<w:sectPr$1><w:headerReference w:type="default" r:id="${newId}"/>`)
  }

  zip.file('word/document.xml', documentXml)
  zip.file('word/_rels/document.xml.rels', rels)
  zip.file('[Content_Types].xml', types)
  return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME })
}

export const GCCCE_EN_RULES: FormattingRules = {
  title: { alignment: 'center', fontSize: '12pt', fontFamily: 'Times New Roman', bold: true },
  authors: { alignment: 'center', fontSize: '10pt', fontFamily: 'Times New Roman', bold: false },
  abstract: { fontSize: '10pt', indent: 'none', keywordsFormat: 'normal' },
  headings: {
    level1: { alignment: 'left', fontSize: '12pt', bold: true, numbering: '1.' },
    level2: { alignment: 'left', fontSize: '10pt', bold: true, numbering: '1.1' },
    level3: { alignment: 'left', fontSize: '10pt', bold: true, numbering: '1.1.1' },
  },
  body: { alignment: 'justify', fontSize: '10pt', fontFamily: 'Times New Roman', lineSpacing: '1', firstLineIndent: '0.25in', paragraphSpacing: '0pt' },
  references: { style: 'APA', hangingIndent: true, order: 'author-year' },
  margins: { top: '2cm', bottom: '2cm', left: '2cm', right: '2cm', header: 'GCCCE2026', footer: 'none' },
  page: { size: 'A4', orientation: 'portrait', columns: 'single' },
}

export async function applyGCCCEFormattingToDocx(userFile: File, recognizedContent: TemplateContentData): Promise<Blob> {
  const template = createTemplateFile()
  const formatted = await generateFromTemplatePreservingFormat(template, userFile, recognizedContent, {
    exactTemplateStyles: true,
    additionalStylesXml: GCCCE_DERIVED_STYLES,
    runInHeading3: true,
    roleStyleIds: {
      title: 'Title1', authors: 'AuthorAffiliation', affiliation: 'AuthorAffiliation', abstract: 'AbstractText',
      abstractEn: 'AbstractText', keywords: 'Keywords1', keywordsEn: 'Keywords1',
      heading1: 'HeadingFirstLevel', heading2: 'HeadingSecondLevel', heading3: 'TextAfterThirdLevelHeading', postHeadBody: 'MainText',
      tableCaption: 'GCCCECaptionExact', figureCaption: 'GCCCECaptionExact', tableHead: 'GCCCETableHeadingExact', tableCell: 'GCCCETableContentsExact',
      referenceHeading: 'HeadingFirstLevel', references: 'GCCCEReferenceExact', body: 'MainText',
    },
    referenceOrder: 'author-year',
  })
  return installOfficialHeaderAndBlindReview(formatted, template)
}
