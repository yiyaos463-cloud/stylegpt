import type { FormattingRules } from './content-based-formatter'

const sizeNear = (text: string, subject: string, fallback: number): string => {
  const match = text.match(new RegExp(`${subject}[^。；;，,\\n]{0,35}?(\\d+(?:\\.\\d+)?)\\s*(?:pt|磅)`, 'i'))
  return `${match ? Number(match[1]) : fallback}pt`
}

const alignmentNear = (text: string, subject: string, fallback: 'left' | 'center' | 'right' | 'justify') => {
  const fragment = text.match(new RegExp(`${subject}[^。；;\\n]{0,40}`, 'i'))?.[0] || ''
  if (/居中|center/i.test(fragment)) return 'center' as const
  if (/右对齐|right/i.test(fragment)) return 'right' as const
  if (/两端对齐|justify/i.test(fragment)) return 'justify' as const
  if (/左对齐|left/i.test(fragment)) return 'left' as const
  return fallback
}

function margin(text: string, side: '上' | '下' | '左' | '右', fallback: number): string {
  const direct = text.match(new RegExp(`${side}(?:边距)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:cm|厘米)`, 'i'))
  const pair = side === '上' || side === '下'
    ? text.match(/上下(?:边距)?\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米)/i)
    : text.match(/左右(?:边距)?\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米)/i)
  return `${Number(direct?.[1] || pair?.[1] || fallback)}cm`
}

/** Convert the user's natural-language requirements into the rules used by the DOCX generator. */
export function parseFormatDescription(description: string): FormattingRules {
  const text = description || ''
  const font = /Times New Roman/i.test(text) ? 'Times New Roman'
    : /微软雅黑|Microsoft YaHei/i.test(text) ? 'Microsoft YaHei'
    : /黑体|SimHei/i.test(text) ? 'SimHei'
    : /宋体|SimSun/i.test(text) ? 'SimSun'
    : 'Times New Roman'
  const lineSpacing = text.match(/(?:行距|行间距)[^。；;\n]{0,12}?(\d+(?:\.\d+)?)\s*倍?/i)?.[1] || '1.5'
  const paragraphSpacing = text.match(/段(?:后|落)?间?距[^。；;\n]{0,12}?(\d+(?:\.\d+)?)\s*(?:pt|磅)/i)?.[1] || '6'
  const indent = text.match(/首行缩进[^。；;\n]{0,12}?(\d+(?:\.\d+)?)\s*(?:字符|字)/i)?.[1] || '2'

  return {
    title: {
      alignment: alignmentNear(text, '标题', 'center') as 'left' | 'center' | 'right',
      fontSize: sizeNear(text, '标题', 16),
      fontFamily: font,
      bold: !/标题[^。；;\n]{0,30}(?:不加粗|常规)/i.test(text),
    },
    authors: {
      alignment: alignmentNear(text, '作者', 'center') === 'center' ? 'center' : 'left',
      fontSize: sizeNear(text, '作者', 12),
      affiliationFormat: 'superscript',
    },
    abstract: { fontSize: sizeNear(text, '摘要', 10), indent: 'first-line', keywordsFormat: 'bold' },
    headings: {
      level1: { alignment: alignmentNear(text, '(?:一级标题|章节标题)', 'left') === 'center' ? 'center' : 'left', fontSize: sizeNear(text, '(?:一级标题|章节标题)', 14), bold: true, numbering: '1.' },
      level2: { alignment: alignmentNear(text, '二级标题', 'left') === 'center' ? 'center' : 'left', fontSize: sizeNear(text, '二级标题', 13), bold: true, numbering: '1.1' },
    },
    body: {
      alignment: alignmentNear(text, '正文', 'justify') as 'left' | 'right' | 'justify',
      fontSize: sizeNear(text, '正文', 12),
      fontFamily: font,
      lineSpacing,
      firstLineIndent: `${indent}字符`,
      paragraphSpacing: `${paragraphSpacing}pt`,
    },
    references: {
      style: /IEEE/i.test(text) ? 'IEEE' : /Harvard/i.test(text) ? 'Harvard' : 'APA',
      hangingIndent: /悬挂缩进|参考文献/i.test(text),
      order: /作者.?年份|author.?year/i.test(text) ? 'author-year' : 'numeric',
    },
    margins: {
      top: margin(text, '上', 2.54), bottom: margin(text, '下', 2.54),
      left: margin(text, '左', 3.17), right: margin(text, '右', 3.17),
    },
    page: {
      size: /Letter/i.test(text) ? 'Letter' : 'A4',
      orientation: /横向|landscape/i.test(text) ? 'landscape' : 'portrait',
      columns: /双栏|两栏|double.?column/i.test(text) ? 'double' : 'single',
    },
  }
}

export function formattingRulesToInstructions(rules: FormattingRules) {
  return { documentType: '智能识别文档', formattingInstructions: rules, specialRequirements: [] }
}
