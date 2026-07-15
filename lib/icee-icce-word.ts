import type { FormattingRules } from './content-based-formatter'
import type { TemplateContentData } from './template-style-generator'
import { generateFromTemplatePreservingFormat } from './template-based-docx-generator'
import JSZip from 'jszip'
import { normalizeReferenceSectionXml } from './reference-section-normalizer'
import {
  ICEE_TEMPLATE_BASE64,
  ICEE_TEMPLATE_FILE_NAME,
} from './builtin-templates/icee-template'

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function encodeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)).map(match => decodeXml(match[1])).join('').trim()
}

async function moveAffiliationsToFootnotes(blob: Blob): Promise<Blob> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const documentPart = zip.file('word/document.xml')
  if (!documentPart) return blob
  let documentXml = await documentPart.async('text')
  const placeholderPattern = /(?:University Department, University Name, Address, City, State, ZIP\/Zone, Country|Group, Laboratory, Address, City, State, ZIP\/Zone, County|Just like this one\.)/i
  const originalFootnotesPart = zip.file('word/footnotes.xml')
  if (originalFootnotesPart) {
    let originalFootnotesXml = await originalFootnotesPart.async('text')
    const placeholderIds = Array.from(originalFootnotesXml.matchAll(/<w:footnote\b[^>]*w:id="(-?\d+)"[^>]*>[\s\S]*?<\/w:footnote>/gi))
      .filter(match => placeholderPattern.test(decodeXml(match[0])))
      .map(match => Number(match[1]))
    for (const id of placeholderIds) {
      originalFootnotesXml = originalFootnotesXml.replace(new RegExp(`<w:footnote\\b[^>]*w:id="${id}"[^>]*>[\\s\\S]*?<\\/w:footnote>`, 'gi'), '')
      documentXml = documentXml.replace(new RegExp(`<w:r\\b[^>]*>(?:(?!<\\/w:r>)[\\s\\S])*<w:footnoteReference\\b[^>]*w:id="${id}"[^>]*\\/?\\s*>(?:(?!<\\/w:r>)[\\s\\S])*<\\/w:r>`, 'gi'), '')
    }
    zip.file('word/footnotes.xml', originalFootnotesXml)
  }
  const allParagraphs = Array.from(documentXml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi)).map(match => match[0])
  const affiliationParagraphs = allParagraphs
    .filter(xml => /<w:pStyle\b[^>]*w:val="ICCEAffiliation"/i.test(xml))
    .map(xml => ({ xml, text: paragraphText(xml) }))
    .filter(item => item.text)
  if (affiliationParagraphs.length === 0) {
    zip.file('word/document.xml', documentXml)
    return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME })
  }

  const existingFootnotesPart = zip.file('word/footnotes.xml')
  const existingFootnotesXml = existingFootnotesPart ? await existingFootnotesPart.async('text') : ''
  const existingIds = Array.from(existingFootnotesXml.matchAll(/<w:footnote\b[^>]*w:id="(-?\d+)"/gi)).map(match => Number(match[1]))
  const firstId = Math.max(0, ...existingIds) + 1
  const assignedIds = affiliationParagraphs.map((_item, index) => firstId + index)

  for (const item of affiliationParagraphs) documentXml = documentXml.replace(item.xml, '')
  const references = affiliationParagraphs.map((_item, index) => {
    const id = assignedIds[index]
    return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  }).join('')
  const authorParagraph = allParagraphs.find(xml => /<w:pStyle\b[^>]*w:val="Authors"/i.test(xml))
  if (authorParagraph) {
    documentXml = documentXml.replace(authorParagraph, authorParagraph.replace(/<\/w:p>$/i, `${references}</w:p>`))
  }
  zip.file('word/document.xml', documentXml)

  const footnoteItems = affiliationParagraphs.map((item, index) => {
    const id = assignedIds[index]
    return `<w:footnote w:id="${id}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve"> ${encodeXml(item.text)}</w:t></w:r></w:p></w:footnote>`
  }).join('')
  const footnotesXml = existingFootnotesXml
    ? existingFootnotesXml.replace(/<\/w:footnotes>/i, `${footnoteItems}</w:footnotes>`)
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes xmlns:w="${WORD_NS}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${footnoteItems}</w:footnotes>`
  zip.file('word/footnotes.xml', footnotesXml)

  const relsPath = 'word/_rels/document.xml.rels'
  const relsPart = zip.file(relsPath)
  if (relsPart) {
    let rels = await relsPart.async('text')
    if (!/relationships\/footnotes/i.test(rels)) {
      const nextId = Math.max(0, ...Array.from(rels.matchAll(/\bId="rId(\d+)"/gi)).map(match => Number(match[1]))) + 1
      rels = rels.replace(/<\/Relationships>/i, `<Relationship Id="rId${nextId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/></Relationships>`)
      zip.file(relsPath, rels)
    }
  }
  const typesPart = zip.file('[Content_Types].xml')
  if (typesPart) {
    let types = await typesPart.async('text')
    if (!/PartName="\/word\/footnotes\.xml"/i.test(types)) {
      types = types.replace(/<\/Types>/i, '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>')
      zip.file('[Content_Types].xml', types)
    }
  }
  return zip.generateAsync({ type: 'blob', mimeType: WORD_MIME })
}

function removeAuthorsBackgroundSection(documentXml: string): string {
  let removing = false
  return documentXml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
    const text = paragraphText(paragraph).replace(/[’‘]/g, "'").trim()
    if (/^AUTHORS?'?\s+BACKGROUND\s*[:：]?$/i.test(text)) {
      removing = true
      return ''
    }
    if (!removing) return paragraph
    const styleId = paragraph.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i)?.[1] || ''
    if (/^(?:heading|head)[-_ ]?\d*$/i.test(styleId)) {
      removing = false
      return paragraph
    }
    return ''
  })
}

// The original ICCE 2026 file encodes several special cases with direct
// formatting instead of reusable styles. These derived styles reproduce the
// official values deterministically when applying them to a different DOCX.
const ICEE_DERIVED_STYLES = `
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCEReferenceExact">
  <w:name w:val="ICCE Reference Exact"/><w:basedOn w:val="Normal"/>
  <w:pPr><w:ind w:start="360" w:hanging="360"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCEAffiliation">
  <w:name w:val="ICCE Affiliation"/><w:basedOn w:val="Normal"/>
  <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCEKeywords">
  <w:name w:val="ICCE Keywords"/><w:basedOn w:val="Abstract"/>
  <w:rPr><w:i/><w:iCs/><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCEHeading3RunIn">
  <w:name w:val="ICCE Heading 3 Run-in"/><w:basedOn w:val="TextIndent"/>
  <w:rPr><w:b/><w:bCs/><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCECaption">
  <w:name w:val="ICCE Caption"/><w:basedOn w:val="Normal"/>
  <w:pPr><w:spacing w:before="0" w:after="120" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:b/><w:bCs/><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCETableText">
  <w:name w:val="ICCE Table Text"/><w:basedOn w:val="Normal"/>
  <w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>
</w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="ICCEEquation">
  <w:name w:val="ICCE Equation"/><w:basedOn w:val="Normal"/>
  <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
</w:style>`

export const ICEE_SUBMISSION_RULES: FormattingRules = {
  title: { alignment: 'center', fontSize: '10pt', fontFamily: 'Arial', bold: true },
  authors: {
    alignment: 'center',
    fontSize: '10pt',
    fontFamily: 'Times New Roman',
    bold: false,
    affiliationFormat: 'footnote',
  },
  abstract: { fontSize: '8pt', indent: 'none', keywordsFormat: 'italic' },
  headings: {
    level1: { alignment: 'left', fontSize: '9pt', bold: true, numbering: 'none' },
    level2: { alignment: 'left', fontSize: '9pt', bold: true, numbering: 'none' },
    level3: { alignment: 'left', fontSize: '10pt', bold: true, numbering: 'none' },
  },
  body: {
    alignment: 'justify',
    fontSize: '10pt',
    fontFamily: 'Times New Roman',
    lineSpacing: '1',
    firstLineIndent: '0.25in',
    paragraphSpacing: '0pt',
  },
  references: { style: 'Harvard', hangingIndent: true, order: 'author-year' },
  margins: {
    top: '2.64cm',
    bottom: '2.64cm',
    left: '3.18cm',
    right: '3.18cm',
    header: 'none',
    footer: 'none',
  },
  page: { size: 'A4', orientation: 'portrait', columns: 'single' },
}

export function createBuiltInICEETemplateFile(): File {
  const bytes = Buffer.from(ICEE_TEMPLATE_BASE64, 'base64')
  return new File([bytes], ICEE_TEMPLATE_FILE_NAME, { type: WORD_MIME })
}

export async function applyICEESubmissionFormattingToDocx(
  userFile: File,
  recognizedContent: TemplateContentData,
): Promise<Blob> {
  const formatted = await generateFromTemplatePreservingFormat(
    createBuiltInICEETemplateFile(),
    userFile,
    recognizedContent,
    {
      exactTemplateStyles: true,
      removeHeadersAndFooters: true,
      additionalStylesXml: ICEE_DERIVED_STYLES,
      roleStyleIds: {
        title: 'Heading',
        authors: 'Authors',
        affiliation: 'ICCEAffiliation',
        abstract: 'Abstract',
        keywords: 'ICCEKeywords',
        heading1: 'Heading1',
        heading2: 'Heading2',
        heading3: 'ICCEHeading3RunIn',
        postHeadBody: 'TextIndent',
        tableCaption: 'ICCECaption',
        figureCaption: 'ICCECaption',
        tableHead: 'ICCETableText',
        tableCell: 'ICCETableText',
        list: 'Listnumbered',
        equation: 'ICCEEquation',
        referenceHeading: 'Heading1',
        references: 'ICCEReferenceExact',
        body: 'TextIndent',
      },
      uppercaseRoles: ['title', 'heading1'],
      runInHeading3: true,
      minimalTableBorders: true,
      referenceOrder: 'author-year',
    },
  )
  const withoutBackgroundZip = await JSZip.loadAsync(await formatted.arrayBuffer())
  const documentPart = withoutBackgroundZip.file('word/document.xml')
  if (documentPart) {
    const withoutBackground = removeAuthorsBackgroundSection(await documentPart.async('text'))
    withoutBackgroundZip.file('word/document.xml', normalizeReferenceSectionXml(withoutBackground, {
      mode: 'unnumbered',
      referenceStyleId: 'ICCEReferenceExact',
    }))
  }
  const withoutBackground = await withoutBackgroundZip.generateAsync({ type: 'blob', mimeType: WORD_MIME })
  return moveAffiliationsToFootnotes(withoutBackground)
}
