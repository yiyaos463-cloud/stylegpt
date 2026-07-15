import JSZip from 'jszip'
import type { FormattingRules } from './content-based-formatter'
import { normalizeFormattingRules } from './formatting-rules-normalizer'

export interface DocxFormatCheck {
  passed: boolean
  score: number
  iterations: number
  checks: Array<{ field: string; expected: string; actual: string; passed: boolean }>
}

const cmToTwips = (value: string | undefined, fallback: number) =>
  Math.round((Number.parseFloat(String(value || '')) || fallback) * 567)

function lastAttributes(xml: string, tag: string) {
  return Array.from(xml.matchAll(new RegExp(`<w:${tag}\\b([^>]*)`, 'gi'))).at(-1)?.[1] || ''
}

function attribute(attributes: string, name: string, fallback = 0) {
  return Number(attributes.match(new RegExp(`w:${name}="(\\d+)"`, 'i'))?.[1] || fallback)
}

function expectedGeometry(input: FormattingRules) {
  const rules = normalizeFormattingRules(input)
  const landscape = rules.page?.orientation === 'landscape'
  const base = rules.page?.size === 'Letter' ? [12240, 15840] : [11906, 16838]
  return {
    rules,
    declaredMargins: input.margins,
    width: landscape ? base[1] : base[0],
    height: landscape ? base[0] : base[1],
    orientation: landscape ? 'landscape' : 'portrait',
    columns: rules.page?.columns === 'double' ? 2 : 1,
    columnGap: cmToTwips(rules.page?.columnGap, 0.83),
    margins: {
      top: cmToTwips(rules.margins?.top, 2.54),
      bottom: cmToTwips(rules.margins?.bottom, 2.54),
      left: cmToTwips(rules.margins?.left, 2.54),
      right: cmToTwips(rules.margins?.right, 2.54),
      header: cmToTwips(rules.margins?.header, 1.27),
      footer: cmToTwips(rules.margins?.footer, 1.27),
    },
  }
}

async function inspect(blob: Blob, rules: FormattingRules, iterations: number): Promise<DocxFormatCheck> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const xml = await zip.file('word/document.xml')?.async('text')
  if (!xml) throw new Error('Generated DOCX is missing word/document.xml')
  const expected = expectedGeometry(rules)
  const page = lastAttributes(xml, 'pgSz')
  const margins = lastAttributes(xml, 'pgMar')
  const columnsAttributes = lastAttributes(xml, 'cols')
  const columnsBlock = Array.from(xml.matchAll(/<w:cols\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:cols>)/gi)).at(-1)
  const actualColumns = attribute(columnsAttributes, 'num', columnsBlock?.[2]?.match(/<w:col\b/gi)?.length || 1)
  const actualOrientation = /w:orient="landscape"/i.test(page) ? 'landscape' : 'portrait'
  const tolerance = 12
  const near = (left: number, right: number) => Math.abs(left - right) <= tolerance
  const checks: DocxFormatCheck['checks'] = []
  const add = (field: string, expectedValue: string | number, actualValue: string | number, passed: boolean) =>
    checks.push({ field, expected: String(expectedValue), actual: String(actualValue), passed })

  add('page.width', expected.width, attribute(page, 'w'), near(expected.width, attribute(page, 'w')))
  add('page.height', expected.height, attribute(page, 'h'), near(expected.height, attribute(page, 'h')))
  add('page.orientation', expected.orientation, actualOrientation, expected.orientation === actualOrientation)
  add('page.columns', expected.columns, actualColumns, expected.columns === actualColumns)
  // A single-column section may legally retain any w:space value; it has no
  // rendered effect. Treating that dormant value as a failure produced false
  // negatives for official Word templates.
  if (expected.columns > 1) {
    add('page.columnGap', expected.columnGap, attribute(columnsAttributes, 'space'), near(expected.columnGap, attribute(columnsAttributes, 'space')))
  }
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const actual = attribute(margins, side)
    add(`margins.${side}`, expected.margins[side], actual, near(expected.margins[side], actual))
  }
  // `none` and literal header text describe header/footer content, not their
  // distance from the page edge. Only validate distances that are numeric.
  for (const side of ['header', 'footer'] as const) {
    const declared = expected.declaredMargins?.[side]
    if (!declared || !/^\s*\d+(?:\.\d+)?\s*(?:cm|in|pt)?\s*$/i.test(String(declared))) continue
    const actual = attribute(margins, side)
    add(`margins.${side}`, expected.margins[side], actual, near(expected.margins[side], actual))
  }
  const failures = checks.filter(check => !check.passed).length
  return { passed: failures === 0, score: Math.max(0, Math.round(100 - failures * (100 / checks.length))), iterations, checks }
}

async function correctGeometry(blob: Blob, rules: FormattingRules): Promise<Blob> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const file = zip.file('word/document.xml')
  if (!file) return blob
  const expected = expectedGeometry(rules)
  const pageTag = `<w:pgSz w:w="${expected.width}" w:h="${expected.height}"${expected.orientation === 'landscape' ? ' w:orient="landscape"' : ''}/>`
  const marginTag = `<w:pgMar w:top="${expected.margins.top}" w:right="${expected.margins.right}" w:bottom="${expected.margins.bottom}" w:left="${expected.margins.left}" w:header="${expected.margins.header}" w:footer="${expected.margins.footer}" w:gutter="0"/>`
  const columnsTag = `<w:cols w:num="${expected.columns}" w:space="${expected.columnGap}"${expected.columns === 2 ? ' w:equalWidth="true"' : ''}/>`
  let xml = await file.async('text')
  xml = xml.replace(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi, (_whole, attributes, content) => {
    const cleaned = String(content)
      .replace(/<w:pgSz\b[^>]*(?:\/>|>[\s\S]*?<\/w:pgSz>)/gi, '')
      .replace(/<w:pgMar\b[^>]*(?:\/>|>[\s\S]*?<\/w:pgMar>)/gi, '')
      .replace(/<w:cols\b[^>]*(?:\/>|>[\s\S]*?<\/w:cols>)/gi, '')
    return `<w:sectPr${attributes}>${cleaned}${pageTag}${marginTag}${columnsTag}</w:sectPr>`
  })
  zip.file('word/document.xml', xml)
  const generated = await zip.generateAsync({ type: 'uint8array' })
  const arrayBuffer = generated.buffer.slice(generated.byteOffset, generated.byteOffset + generated.byteLength) as ArrayBuffer
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}

/** Generate → inspect actual OOXML → correct → inspect again. */
export async function runDocxFormatLoop(blob: Blob, rules: FormattingRules, options: { allowCorrection?: boolean } = {}): Promise<{ blob: Blob; report: DocxFormatCheck }> {
  const first = await inspect(blob, rules, 1)
  if (first.passed || options.allowCorrection === false) return { blob, report: first }
  const corrected = await correctGeometry(blob, rules)
  return { blob: corrected, report: await inspect(corrected, rules, 2) }
}
