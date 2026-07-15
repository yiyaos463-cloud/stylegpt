import type { FormattingRules } from './content-based-formatter'
import type { TemplateContentData } from './template-style-generator'
import { generateFromTemplatePreservingFormat } from './template-based-docx-generator'
import {
  ICEEL_TEMPLATE_BASE64,
  ICEEL_TEMPLATE_FILE_NAME,
} from './builtin-templates/iceel-template'
import { normalizeReferenceSectionXml } from './reference-section-normalizer'

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const ICEEL_DERIVED_STYLES = `
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICEELBibEntry">
  <w:name w:val="ICEEL Bibliography Entry"/><w:basedOn w:val="Para"/>
  <w:pPr><w:ind w:start="360" w:hanging="360"/><w:spacing w:after="60" w:line="168" w:lineRule="atLeast"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Linux Libertine O" w:hAnsi="Linux Libertine O" w:eastAsia="Linux Libertine O" w:cs="Linux Libertine O"/><w:sz w:val="14"/><w:szCs w:val="14"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICEELAuthorsBackground">
  <w:name w:val="ICEEL Authors Background Unnumbered"/><w:basedOn w:val="Head1"/>
  <w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr>
</w:style>`

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)).map(match => decodeXml(match[1])).join('').trim()
}

async function makeAuthorsBackgroundUnnumbered(blob: Blob): Promise<Blob> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const part = zip.file('word/document.xml')
  if (!part) return blob
  let xml = await part.async('text')
  xml = normalizeReferenceSectionXml(xml, {
    mode: 'numeric-brackets',
    referenceStyleId: 'ICEELBibEntry',
    authorsBackgroundStyleId: 'ICEELAuthorsBackground',
  })
  xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    const text = paragraphText(paragraph).replace(/[’‘]/g, "'").replace(/^\s*\d+(?:\.\d+)*[.)]?\s*/, '')
    if (!/^AUTHORS?'?\s+BACKGROUND\s*[:：]?$/i.test(text)) return paragraph
    const style = '<w:pStyle w:val="ICEELAuthorsBackground"/>'
    let updated = paragraph
    if (/<w:pStyle\b/i.test(updated)) updated = updated.replace(/<w:pStyle\b[^>]*\/?\s*>/i, style)
    else if (/<w:pPr\b[^>]*>/i.test(updated)) updated = updated.replace(/<w:pPr\b([^>]*)>/i, `<w:pPr$1>${style}`)
    else updated = updated.replace(/^(<w:p\b[^>]*>)/i, `$1<w:pPr>${style}</w:pPr>`)
    // The official sample carries a direct numbering override. Direct paragraph
    // properties win over the style, so remove it for this unnumbered back matter.
    return updated.replace(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/gi, '')
  })
  zip.file('word/document.xml', xml)
  return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME })
}

export const ICEEL_SUBMISSION_RULES: FormattingRules = {
  title: { alignment: 'left', fontSize: '12pt', fontFamily: 'Linux Biolinum O', bold: true },
  authors: { alignment: 'left', fontSize: '10pt', fontFamily: 'Linux Biolinum O', bold: false },
  abstract: { fontSize: '8pt', indent: 'none', keywordsFormat: 'normal' },
  headings: {
    level1: { alignment: 'left', fontSize: '9pt', bold: true, numbering: '1.' },
    level2: { alignment: 'left', fontSize: '9pt', bold: true, numbering: '1.1' },
    level3: { alignment: 'left', fontSize: '9pt', bold: false, numbering: '1.1.1' },
  },
  body: {
    alignment: 'justify',
    fontSize: '9pt',
    fontFamily: 'Linux Libertine O',
    lineSpacing: '0.9',
    firstLineIndent: '0.42cm',
    paragraphSpacing: '0pt',
  },
  references: { style: 'ACM', hangingIndent: true, order: 'numeric' },
  margins: {
    top: '3.10cm',
    bottom: '5.01cm',
    left: '2.54cm',
    right: '3.60cm',
    header: 'none',
    footer: 'none',
  },
  page: { size: 'Letter', orientation: 'portrait', columns: 'single' },
}

export function createBuiltInICEELTemplateFile(): File {
  const bytes = Buffer.from(ICEEL_TEMPLATE_BASE64, 'base64')
  return new File([bytes], ICEEL_TEMPLATE_FILE_NAME, { type: WORD_MIME })
}

export async function applyICEELSubmissionFormattingToDocx(
  userFile: File,
  recognizedContent: TemplateContentData,
): Promise<Blob> {
  const templateFile = createBuiltInICEELTemplateFile()
  const formatted = await generateFromTemplatePreservingFormat(templateFile, userFile, recognizedContent, {
    exactTemplateStyles: true,
    removeHeadersAndFooters: true,
    additionalStylesXml: ICEEL_DERIVED_STYLES,
    roleStyleIds: {
      title: 'Titledocument',
      authors: 'Authors',
      affiliation: 'Affiliation',
      abstract: 'Abstract',
      keywords: 'KeyWords',
      heading1: 'Head1',
      heading2: 'Head2',
      heading3: 'Head3',
      postHeadBody: 'PostHeadPara',
      tableCaption: 'TableCaption',
      figureCaption: 'FigureCaption',
      tableCell: 'TableCell',
      image: 'Image',
      equation: 'DisplayFormula',
      referenceHeading: 'ReferenceHead',
      references: 'ICEELBibEntry',
      body: 'Para',
    },
    referenceOrder: 'numeric',
  })
  return makeAuthorsBackgroundUnnumbered(formatted)
}
