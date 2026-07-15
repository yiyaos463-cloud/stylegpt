import type { FormattingRules } from './content-based-formatter'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function firstDefined(...values: unknown[]) {
  return values.find(value => value !== undefined && value !== null && value !== '')
}

function numberFrom(value: unknown, fallback: number): number {
  const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, '.'))
  return Number.isFinite(parsed) ? parsed : fallback
}

function unit(value: unknown, fallback: string, target: 'cm' | 'pt'): string {
  if (value === undefined || value === null || value === '') return fallback
  const raw = String(value).trim().toLowerCase()
  let amount = numberFrom(raw, numberFrom(fallback, 0))
  if (target === 'cm') {
    if (/(?:inches?|in)\s*$|英寸/.test(raw)) amount *= 2.54
    else if (/mm\s*$|毫米/.test(raw)) amount /= 10
    else if (/pt\s*$|磅/.test(raw)) amount *= 0.0352778
  } else if (/px\s*$/.test(raw)) {
    amount *= 0.75
  }
  return `${Number(amount.toFixed(3))}${target}`
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const normalized = String(value ?? '').trim().toLowerCase()
  return allowed.find(item => item.toLowerCase() === normalized) || fallback
}

function boolValue(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (/^(?:true|yes|1|是|加粗)$/i.test(String(value ?? '').trim())) return true
  if (/^(?:false|no|0|否|不加粗|常规)$/i.test(String(value ?? '').trim())) return false
  return fallback
}

/** Convert unpredictable LLM JSON into the strict units and enums used by the DOCX generators. */
export function normalizeFormattingRules(input: unknown, fallbackInput: FormattingRules = {}): FormattingRules {
  const source = record(input)
  const fallback = record(fallbackInput)
  const section = (key: string) => record(firstDefined(source[key], fallback[key]))
  const nested = (parent: string, key: string) => {
    const sourceParent = record(source[parent])
    const fallbackParent = record(fallback[parent])
    return record(firstDefined(sourceParent[key], fallbackParent[key]))
  }

  const title = section('title')
  const authors = section('authors')
  const abstract = section('abstract')
  const body = section('body')
  const references = section('references')
  const margins = section('margins')
  const page = section('page')
  const level1 = nested('headings', 'level1')
  const level2 = nested('headings', 'level2')
  const level3 = nested('headings', 'level3')

  const alignment = (value: unknown, fallbackValue: 'left' | 'center' | 'right' | 'justify') => {
    const raw = String(value ?? '').toLowerCase()
    if (/center|居中/.test(raw)) return 'center' as const
    if (/right|右/.test(raw)) return 'right' as const
    if (/justify|both|两端/.test(raw)) return 'justify' as const
    if (/left|左/.test(raw)) return 'left' as const
    return fallbackValue
  }
  const heading = <T extends '1.' | '1.1' | '1.1.1'>(value: Record<string, unknown>, numbering: T): {
    alignment: 'left' | 'center'
    fontSize: string
    bold: boolean
    numbering: T | 'none'
  } => ({
    alignment: alignment(value.alignment, 'left') === 'center' ? 'center' as const : 'left' as const,
    fontSize: unit(value.fontSize, '12pt', 'pt'),
    bold: boolValue(value.bold, true),
    numbering: enumValue(value.numbering, [numbering, 'none'] as readonly (T | 'none')[], 'none'),
  })

  const rawIndent = firstDefined(body.firstLineIndent, '0字符')
  const indent = typeof rawIndent === 'number'
    ? `${rawIndent}cm`
    : String(rawIndent).trim() || '0字符'

  return {
    title: {
      alignment: alignment(title.alignment, 'center') as 'left' | 'center' | 'right',
      fontSize: unit(title.fontSize, '16pt', 'pt'),
      fontFamily: String(firstDefined(title.fontFamily, 'Times New Roman')),
      bold: boolValue(title.bold, true),
    },
    authors: {
      alignment: alignment(authors.alignment, 'center') === 'center' ? 'center' : 'left',
      fontSize: unit(authors.fontSize, '12pt', 'pt'),
      fontFamily: String(firstDefined(authors.fontFamily, body.fontFamily, 'Times New Roman')),
      bold: boolValue(authors.bold, false),
      affiliationFormat: enumValue(authors.affiliationFormat, ['superscript', 'footnote', 'brackets'] as const, 'superscript'),
    },
    abstract: {
      fontSize: unit(abstract.fontSize, '10pt', 'pt'),
      indent: enumValue(abstract.indent, ['first-line', 'none'] as const, 'none'),
      keywordsFormat: enumValue(abstract.keywordsFormat, ['bold', 'italic', 'normal'] as const, 'normal'),
    },
    headings: {
      level1: heading(level1, '1.'),
      level2: heading(level2, '1.1'),
      level3: heading(level3, '1.1.1'),
    },
    body: {
      alignment: alignment(body.alignment, 'justify') as 'left' | 'right' | 'justify',
      fontSize: unit(body.fontSize, '12pt', 'pt'),
      fontFamily: String(firstDefined(body.fontFamily, 'Times New Roman')),
      lineSpacing: String(numberFrom(body.lineSpacing, 1.5)),
      firstLineIndent: indent,
      paragraphSpacing: unit(body.paragraphSpacing, '6pt', 'pt'),
    },
    references: {
      style: enumValue(String(references.style ?? '').toUpperCase(), ['APA', 'IEEE', 'ACM', 'Harvard'] as const, 'APA'),
      hangingIndent: boolValue(references.hangingIndent, false),
      order: enumValue(references.order, ['numeric', 'author-year'] as const, 'numeric'),
    },
    margins: {
      top: unit(margins.top, '2.54cm', 'cm'),
      bottom: unit(margins.bottom, '2.54cm', 'cm'),
      left: unit(margins.left, '2.54cm', 'cm'),
      right: unit(margins.right, '2.54cm', 'cm'),
      header: unit(margins.header, '1.27cm', 'cm'),
      footer: unit(margins.footer, '1.27cm', 'cm'),
    },
    page: {
      size: enumValue(page.size, ['A4', 'Letter'] as const, 'A4'),
      orientation: enumValue(page.orientation, ['portrait', 'landscape'] as const, 'portrait'),
      columns: enumValue(page.columns, ['single', 'double'] as const, 'single'),
      columnGap: unit(page.columnGap, '0.83cm', 'cm'),
    },
  }
}
