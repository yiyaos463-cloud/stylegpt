import type { FormattingRules } from './content-based-formatter'
import { normalizeFormattingRules } from './formatting-rules-normalizer'

export interface LatexFormatAnalysis {
  rules: FormattingRules
  documentClass: string
  classOptions: string[]
  detectedCommands: string[]
  warnings: string[]
}

function withoutComments(source: string) {
  return source.replace(/(^|[^\\])%.*$/gm, '$1')
}

function lengthCm(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const match = value.trim().match(/(-?\d+(?:\.\d+)?)\s*(mm|cm|in|pt|bp|pc)?/i)
  if (!match) return fallback
  const amount = Number(match[1])
  switch ((match[2] || 'cm').toLowerCase()) {
    case 'mm': return amount / 10
    case 'in': return amount * 2.54
    case 'pt': return amount * 0.03514598
    case 'bp': return amount * 0.03527778
    case 'pc': return amount * 0.4217518
    default: return amount
  }
}

function pt(value: string | undefined, fallback: number) {
  if (!value) return fallback
  const match = value.match(/(-?\d+(?:\.\d+)?)\s*(pt|bp|px)?/i)
  if (!match) return fallback
  const amount = Number(match[1])
  return match[2]?.toLowerCase() === 'bp' ? amount * 1.00375
    : match[2]?.toLowerCase() === 'px' ? amount * 0.75
    : amount
}

function optionMap(value: string) {
  const result = new Map<string, string>()
  for (const item of value.split(',')) {
    const [rawKey, ...rest] = item.trim().split('=')
    if (!rawKey) continue
    result.set(rawKey.toLowerCase(), rest.join('=').trim())
  }
  return result
}

function findGeometry(source: string) {
  const chunks = [
    ...Array.from(source.matchAll(/\\(?:usepackage|RequirePackage)\s*\[([^\]]+)\]\s*\{geometry\}/gi)).map(match => match[1]),
    ...Array.from(source.matchAll(/\\geometry\s*\{([^}]+)\}/gi)).map(match => match[1]),
  ]
  return optionMap(chunks.join(','))
}

function commandLength(source: string, name: string) {
  return source.match(new RegExp(`\\\\(?:setlength|addtolength)\\s*\\{\\\\${name}\\}\\s*\\{([^}]+)\\}`, 'i'))?.[1]
}

function fontSizeFromCommands(source: string, fallback: number) {
  const sizes = Array.from(source.matchAll(/\\fontsize\s*\{([^}]+)\}\s*\{([^}]+)\}\s*\\selectfont/gi))
    .map(match => pt(match[1], NaN))
    .filter(Number.isFinite)
  return sizes.length ? sizes[0] : fallback
}

function sectionSize(source: string, section: 'section' | 'subsection' | 'subsubsection', fallback: number) {
  const titleFormat = source.match(new RegExp(`\\\\titleformat\\s*\\{\\\\${section}\\}\\s*\\{([^}]*)\\}`, 'i'))?.[1] || ''
  const explicit = titleFormat.match(/\\fontsize\s*\{([^}]+)\}/i)?.[1]
  if (explicit) return pt(explicit, fallback)
  if (/\\Huge\b/.test(titleFormat)) return 24.88
  if (/\\huge\b/.test(titleFormat)) return 20.74
  if (/\\LARGE\b/.test(titleFormat)) return 17.28
  if (/\\Large\b/.test(titleFormat)) return 14.4
  if (/\\large\b/.test(titleFormat)) return 12
  if (/\\small\b/.test(titleFormat)) return 9
  if (/\\footnotesize\b/.test(titleFormat)) return 8
  return fallback
}

/** Deterministically interpret the common layout commands in .tex/.cls source. */
export function analyzeLatexFormatting(sourceInput: string, fileName = 'template.tex'): LatexFormatAnalysis {
  const source = withoutComments(sourceInput)
  const documentClassMatch = source.match(/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]+)\}/i)
  const loadClassMatches = Array.from(source.matchAll(/\\LoadClass\s*(?:\[([^\]]*)\])?\s*\{([^}]+)\}/gi))
  const loadedClass = loadClassMatches.at(-1)
  const documentClass = (documentClassMatch?.[2] || loadedClass?.[2] || '').trim()
  // A project with a custom class usually has options in both main.tex's
  // documentclass and the class file's LoadClass. Both affect final layout.
  const classOptions = [
    documentClassMatch?.[1] || '',
    ...loadClassMatches.map(match => match[1] || ''),
  ].flatMap(value => value.split(',')).map(value => value.trim()).filter(Boolean)
  const optionText = classOptions.join(',').toLowerCase()
  const geometry = findGeometry(source)
  const warnings: string[] = []
  const detectedCommands: string[] = []

  const sizeOption = classOptions.find(option => /^\d+(?:\.\d+)?pt$/i.test(option))
  let bodySize = pt(sizeOption, /IEEEtran/i.test(documentClass) ? 10 : 10)
  bodySize = fontSizeFromCommands(source, bodySize)

  const pageSize: 'A4' | 'Letter' = /letterpaper/i.test(optionText) || geometry.has('letterpaper')
    ? 'Letter'
    : 'A4'
  const landscape = /landscape/i.test(optionText) || geometry.has('landscape')
  const doubleColumn = /(?:^|,)\s*twocolumn(?:,|$)/i.test(optionText)
    || /\\twocolumn\b|\\@twocolumntrue\b/i.test(source)
    || /(?:sigconf|sigplan|acmsmall|acmlarge)/i.test(optionText)
  const forcedSingle = /(?:^|,)\s*onecolumn(?:,|$)/i.test(optionText) || /\\onecolumn\b|\\@twocolumnfalse\b/i.test(source)

  const uniformMargin = lengthCm(geometry.get('margin'), NaN)
  const horizontalMargin = lengthCm(geometry.get('hmargin'), NaN)
  const verticalMargin = lengthCm(geometry.get('vmargin'), NaN)
  const marginValue = (key: string, pair: number, defaultValue: number) => {
    const exact = geometry.get(key)
    if (exact) return lengthCm(exact, defaultValue)
    if (Number.isFinite(pair)) return pair
    if (Number.isFinite(uniformMargin)) return uniformMargin
    return defaultValue
  }
  const left = marginValue('left', horizontalMargin, 2.54)
  const right = marginValue('right', horizontalMargin, 2.54)
  const top = marginValue('top', verticalMargin, 2.54)
  const bottom = marginValue('bottom', verticalMargin, 2.54)

  const mainFont = source.match(/\\setmainfont(?:\[[^\]]*\])?\s*\{([^}]+)\}/i)?.[1]
    || (/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{(?:newtxtext|mathptmx|times)\}/i.test(source) ? 'Times New Roman' : undefined)
    || (/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{helvet\}/i.test(source) ? 'Arial' : undefined)
    || 'Times New Roman'
  const lineSpacing = Number(
    source.match(/\\(?:setstretch|linespread)\s*\{([\d.]+)\}/i)?.[1]
    || (/\\(?:onehalfspacing|begin\{onehalfspace\})/i.test(source) ? 1.5 : /\\(?:doublespacing|begin\{doublespace\})/i.test(source) ? 2 : 1)
  )
  const parIndent = commandLength(source, 'parindent')
  const parSkip = commandLength(source, 'parskip')
  const columnSep = commandLength(source, 'columnsep')

  const referenceStyle: 'APA' | 'IEEE' | 'ACM' | 'Harvard' = /IEEEtran|ieeetr/i.test(source) ? 'IEEE'
    : /ACM-Reference-Format|acmart/i.test(source) ? 'ACM'
    : /apalike|apa/i.test(source) ? 'APA'
    : /authoryear|natbib/i.test(source) ? 'Harvard'
    : 'APA'

  if (documentClass) detectedCommands.push(`documentclass=${documentClass}`)
  if (classOptions.length) detectedCommands.push(`options=${classOptions.join(',')}`)
  if (geometry.size) detectedCommands.push(`geometry=${Array.from(geometry.entries()).map(([key, value]) => value ? `${key}=${value}` : key).join(',')}`)
  if (columnSep) detectedCommands.push(`columnsep=${columnSep}`)
  if (parIndent) detectedCommands.push(`parindent=${parIndent}`)
  if (!documentClass) warnings.push(`${fileName} 未找到 documentclass/LoadClass，页面默认值需要人工确认`)
  if (!geometry.size) warnings.push('未找到 geometry 的明确边距设置，边距使用通用默认值')

  const rules = normalizeFormattingRules({
    title: {
      alignment: /\\raggedright\b/.test(source.match(/\\titleformat\s*\{\\title\}\s*\{([^}]*)\}/i)?.[1] || '') ? 'left' : 'center',
      fontSize: `${sectionSize(source, 'section', bodySize * 1.44)}pt`,
      fontFamily: mainFont,
      bold: true,
    },
    authors: { alignment: 'center', fontSize: `${bodySize}pt`, fontFamily: mainFont, bold: false },
    abstract: { fontSize: `${Math.max(8, bodySize - 1)}pt`, indent: 'none', keywordsFormat: 'bold' },
    headings: {
      level1: { alignment: 'left', fontSize: `${sectionSize(source, 'section', bodySize * 1.2)}pt`, bold: true, numbering: /\\section\*/.test(source) ? 'none' : '1.' },
      level2: { alignment: 'left', fontSize: `${sectionSize(source, 'subsection', bodySize * 1.1)}pt`, bold: true, numbering: /\\subsection\*/.test(source) ? 'none' : '1.1' },
      level3: { alignment: 'left', fontSize: `${sectionSize(source, 'subsubsection', bodySize)}pt`, bold: true, numbering: /\\subsubsection\*/.test(source) ? 'none' : '1.1.1' },
    },
    body: {
      alignment: /\\raggedright\b/.test(source) ? 'left' : 'justify',
      fontSize: `${bodySize}pt`,
      fontFamily: mainFont,
      lineSpacing: String(Number.isFinite(lineSpacing) ? lineSpacing : 1),
      firstLineIndent: parIndent ? `${lengthCm(parIndent, 0)}cm` : '0cm',
      paragraphSpacing: parSkip ? `${pt(parSkip, 0)}pt` : '0pt',
    },
    references: { style: referenceStyle, hangingIndent: true, order: referenceStyle === 'IEEE' ? 'numeric' : 'author-year' },
    margins: { top: `${top}cm`, bottom: `${bottom}cm`, left: `${left}cm`, right: `${right}cm` },
    page: {
      size: pageSize,
      orientation: landscape ? 'landscape' : 'portrait',
      columns: forcedSingle ? 'single' : doubleColumn ? 'double' : 'single',
      columnGap: `${lengthCm(columnSep, 0.83)}cm`,
    },
  })

  return { rules, documentClass, classOptions, detectedCommands, warnings }
}
