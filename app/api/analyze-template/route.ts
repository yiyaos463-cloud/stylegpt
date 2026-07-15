import { NextRequest, NextResponse } from 'next/server'
import mammoth from 'mammoth'
import JSZip from 'jszip'
import OpenAI from 'openai'
import { PDFParse } from 'pdf-parse'

import type { FormattingRules } from '@/lib/content-based-formatter'
import { analyzeTemplateFormatting } from '@/lib/template-style-generator'
import { normalizeFormattingRules } from '@/lib/formatting-rules-normalizer'
import { analyzeLatexFormatting } from '@/lib/latex-format-analyzer'
import { readLatexProject, type LatexProject } from '@/lib/latex-project-reader'

export const runtime = 'nodejs'
export const maxDuration = 180

const openai = new OpenAI({
  apiKey: process.env.QWEN_API_KEY,
  baseURL: process.env.QWEN_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  timeout: 60_000,
  maxRetries: 1,
})

const QWEN_MODEL = 'qwen-plus'
const SUPPORTED_EXTENSIONS = new Set(['docx', 'tex', 'tes', 'cls', 'zip', 'pdf'])

type AnalysisResult = {
  summary: string
  formatDescription: string
  rules: FormattingRules
  confidence: 'high' | 'medium' | 'low'
  warnings: string[]
}

function extensionOf(name: string) {
  return name.toLowerCase().split('.').pop() || ''
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function extractJsonObject(value: string) {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const candidate = (fenced || value).trim()
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1))
    throw new Error('AI 未返回有效的 JSON 格式分析')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function mergeRules(primary: FormattingRules, exact: FormattingRules): FormattingRules {
  const merge = (left: unknown, right: unknown): unknown => {
    if (!isRecord(left) || !isRecord(right)) return right ?? left
    const output: Record<string, unknown> = { ...left }
    for (const [key, value] of Object.entries(right)) output[key] = merge(output[key], value)
    return output
  }
  return merge(primary, exact) as FormattingRules
}

function fallbackDescription(fileName: string, rules: FormattingRules) {
  const page = rules.page || {}
  const margins = rules.margins || {}
  const body = rules.body || {}
  const title = rules.title || {}
  const heading1 = rules.headings?.level1 || {}
  const heading2 = rules.headings?.level2 || {}
  return `# ${fileName} 格式识别结果

## 页面设置
- 纸张：${page.size || '模板未明确'}
- 方向：${page.orientation === 'landscape' ? '横向' : '纵向'}
- 分栏：${page.columns === 'double' ? '双栏' : '单栏'}
- 页边距：上 ${margins.top || '未明确'}；下 ${margins.bottom || '未明确'}；左 ${margins.left || '未明确'}；右 ${margins.right || '未明确'}

## 字体与段落
- 标题：${title.fontFamily || '模板默认字体'}，${title.fontSize || '字号未明确'}，${title.bold ? '加粗' : '常规'}，${title.alignment || '对齐未明确'}
- 一级标题：${heading1.fontSize || '字号未明确'}，${heading1.bold ? '加粗' : '常规'}，${heading1.alignment || '左对齐'}
- 二级标题：${heading2.fontSize || '字号未明确'}，${heading2.bold ? '加粗' : '常规'}，${heading2.alignment || '左对齐'}
- 正文：${body.fontFamily || '模板默认字体'}，${body.fontSize || '字号未明确'}，${body.alignment || '对齐未明确'}，行距 ${body.lineSpacing || '未明确'}

> 这是从模板文件中确定性提取的基础结果。AI 深度分析暂时不可用时，系统仍会在排版阶段直接套用 Word 模板中的真实样式。`
}

async function docxEvidence(file: File) {
  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)
  const [{ value: text }, zip] = await Promise.all([
    mammoth.extractRawText({ buffer }),
    JSZip.loadAsync(arrayBuffer),
  ])
  const [documentXml = '', stylesXml = ''] = await Promise.all([
    zip.file('word/document.xml')?.async('text'),
    zip.file('word/styles.xml')?.async('text'),
  ])
  const styleRows = Array.from(stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi))
    .slice(0, 120)
    .map((match) => {
      const id = match[1].match(/w:styleId="([^"]+)"/i)?.[1] || ''
      const name = match[2].match(/<w:name\b[^>]*w:val="([^"]+)"/i)?.[1] || id
      const basedOn = match[2].match(/<w:basedOn\b[^>]*w:val="([^"]+)"/i)?.[1] || ''
      const fonts = match[2].match(/<w:rFonts\b[^>]*>/i)?.[0] || ''
      const size = match[2].match(/<w:sz\b[^>]*w:val="([^"]+)"/i)?.[1] || ''
      const spacing = match[2].match(/<w:spacing\b[^>]*>/i)?.[0] || ''
      const indent = match[2].match(/<w:ind\b[^>]*>/i)?.[0] || ''
      const align = match[2].match(/<w:jc\b[^>]*w:val="([^"]+)"/i)?.[1] || ''
      return { id, name: decodeXml(name), basedOn, fonts, halfPointSize: size, spacing, indent, align }
    })
  const sections = Array.from(documentXml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/gi))
    .slice(-8)
    .map((match) => match[0].slice(0, 3500))
  return {
    text: text.slice(0, 26000),
    structuralEvidence: JSON.stringify({ styles: styleRows, sections }).slice(0, 30000),
  }
}

async function extractEvidence(file: File, extension: string, latexProject?: LatexProject | null) {
  if (extension === 'docx') return docxEvidence(file)
  if (extension === 'pdf') {
    const parser = new PDFParse({ data: Buffer.from(await file.arrayBuffer()) })
    try {
      const result = await parser.getText()
      return { text: result.text.slice(0, 50000), structuralEvidence: '' }
    } finally {
      await parser.destroy()
    }
  }
  if (extension === 'zip' && latexProject) {
    const latex = analyzeLatexFormatting(latexProject.combinedSource, latexProject.mainFile)
    return {
      text: latexProject.combinedSource.slice(0, 100_000),
      structuralEvidence: JSON.stringify({
        parser: 'deterministic-latex-project',
        mainFile: latexProject.mainFile,
        sourceFiles: latexProject.sources.map(source => source.path),
        documentClass: latex.documentClass,
        classOptions: latex.classOptions,
        detectedCommands: latex.detectedCommands,
        warnings: [...latexProject.warnings, ...latex.warnings],
        rules: latex.rules,
      }).slice(0, 40_000),
    }
  }
  const text = (await file.text()).slice(0, 50000)
  const latex = ['tex', 'tes', 'cls'].includes(extension) ? analyzeLatexFormatting(text, file.name) : null
  return {
    text,
    structuralEvidence: latex ? JSON.stringify({
      parser: 'deterministic-latex',
      documentClass: latex.documentClass,
      classOptions: latex.classOptions,
      detectedCommands: latex.detectedCommands,
      warnings: latex.warnings,
      rules: latex.rules,
    }) : '',
  }
}

function normalizeAnalysis(raw: unknown, fallbackRules: FormattingRules, fileName: string): AnalysisResult {
  const value = isRecord(raw) ? raw : {}
  const aiRules = isRecord(value.rules) ? (value.rules as FormattingRules) : {}
  const confidence = ['high', 'medium', 'low'].includes(String(value.confidence))
    ? value.confidence as AnalysisResult['confidence']
    : 'medium'
  const aiDescription = typeof value.formatDescription === 'string' && value.formatDescription.trim()
    ? value.formatDescription.trim()
    : fallbackDescription(fileName, fallbackRules)
  const measuredPage = fallbackRules.page
    ? `- 纸张：${fallbackRules.page.size || '未明确'}\n- 页面方向：${fallbackRules.page.orientation === 'landscape' ? '横向' : '纵向'}\n- 分栏：${fallbackRules.page.columns === 'double' ? '双栏' : '单栏'}\n- 页边距：上 ${fallbackRules.margins?.top || '未明确'}；下 ${fallbackRules.margins?.bottom || '未明确'}；左 ${fallbackRules.margins?.left || '未明确'}；右 ${fallbackRules.margins?.right || '未明确'}`
    : ''
  const formatDescription = measuredPage
    ? `# 系统从 Word XML 实测的页面设置\n${measuredPage}\n\n> 以上为模板文件的确定性测量值；若下方 AI 分析与之冲突，以本节为准。\n\n${aiDescription}`
    : aiDescription
  return {
    summary: typeof value.summary === 'string' ? value.summary : `${fileName} 格式已识别`,
    formatDescription,
    rules: normalizeFormattingRules(mergeRules(aiRules, fallbackRules)),
    confidence,
    warnings: Array.isArray(value.warnings) ? value.warnings.map(String).slice(0, 12) : [],
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('templateFile') as File | null
    if (!file) return NextResponse.json({ error: '请选择格式模板文件' }, { status: 400 })
    if (file.size > 25 * 1024 * 1024) return NextResponse.json({ error: '模板文件不能超过 25 MB' }, { status: 400 })
    const extension = extensionOf(file.name)
    if (!SUPPORTED_EXTENSIONS.has(extension)) {
      return NextResponse.json({ error: '格式识别支持 .docx、LaTeX .zip、.tex/.tes、.cls 和 .pdf' }, { status: 400 })
    }

    const latexProject = extension === 'zip' ? await readLatexProject(file) : null
    const exactRules = extension === 'docx'
      ? await analyzeTemplateFormatting(file)
      : extension === 'zip' && latexProject
        ? analyzeLatexFormatting(latexProject.combinedSource, latexProject.mainFile).rules
      : ['tex', 'tes', 'cls'].includes(extension)
        ? analyzeLatexFormatting(await file.text(), file.name).rules
        : {}
    const evidence = await extractEvidence(file, extension, latexProject)
    if (!evidence.text.trim() && !evidence.structuralEvidence) {
      throw new Error('模板中没有可供识别的文字或格式结构')
    }

    try {
      if (!process.env.QWEN_API_KEY) throw new Error('未配置 QWEN_API_KEY')
      const completion = await openai.chat.completions.create({
        model: QWEN_MODEL,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `你是专业的学术论文模板格式分析器。请像审查官方投稿模板一样，尽可能精确、详细、量化地分析模板。必须区分“模板明确值”“根据样例推断”“模板未明确”，禁止编造。只输出 JSON。`,
          },
          {
            role: 'user',
            content: `分析模板文件：${file.name}（${extension}）。

请详细覆盖：页面尺寸、方向、边距、分栏、页眉页脚页码；标题、作者、单位、摘要、关键词、1-3级标题、正文、列表、表格与图题、公式、代码、脚注、致谢、附录、参考文献的字体字号字形、对齐、缩进、行距、段前段后、编号；图表位置；引用体系；双盲、可访问性、禁止事项和提交要求。

返回严格 JSON：
{
  "summary": "一段核心概述",
  "formatDescription": "可直接给排版模型使用的中文 Markdown 详细规范",
  "rules": {
    "title":{"alignment":"center|left|right","fontSize":"如 14pt","fontFamily":"字体","bold":true},
    "authors":{"alignment":"center|left","fontSize":"如 10pt","fontFamily":"字体","bold":false,"affiliationFormat":"superscript|footnote|brackets"},
    "abstract":{"fontSize":"如 10pt","indent":"first-line|none","keywordsFormat":"bold|italic|normal"},
    "headings":{"level1":{"alignment":"left|center","fontSize":"如 12pt","bold":true,"numbering":"1.|none"},"level2":{"alignment":"left|center","fontSize":"如 10pt","bold":true,"numbering":"1.1|none"},"level3":{"alignment":"left|center","fontSize":"如 10pt","bold":true,"numbering":"1.1.1|none"}},
    "body":{"alignment":"justify|left|right","fontSize":"如 10pt","fontFamily":"字体","lineSpacing":"如 1.0","firstLineIndent":"如 0.63cm 或 0字符","paragraphSpacing":"如 0pt"},
    "references":{"style":"APA|IEEE|ACM|Harvard","hangingIndent":true,"order":"numeric|author-year"},
    "margins":{"top":"cm值","bottom":"cm值","left":"cm值","right":"cm值","header":"cm值","footer":"cm值"},
    "page":{"size":"A4|Letter","orientation":"portrait|landscape","columns":"single|double"}
  },
  "confidence":"high|medium|low",
  "warnings":["未明确或需要人工确认的事项"]
}

DOCX 确定性测量结果（这些数值优先于推断）：
${JSON.stringify(exactRules)}

模板结构证据：
${evidence.structuralEvidence}

模板文字内容：
${evidence.text}`,
          },
        ],
      })
      const content = completion.choices[0]?.message?.content || ''
      const analysis = normalizeAnalysis(extractJsonObject(content), exactRules, file.name)
      return NextResponse.json({ success: true, source: 'qwen+template', ...analysis })
    } catch (aiError) {
      console.warn('模板 AI 分析失败，使用确定性结果:', aiError)
      if (extension !== 'docx') throw aiError
      return NextResponse.json({
        success: true,
        source: 'template-fallback',
        summary: '已读取 Word 模板的真实样式；AI 深度说明暂时不可用',
        formatDescription: fallbackDescription(file.name, exactRules),
        rules: normalizeFormattingRules(exactRules),
        confidence: 'medium',
        warnings: ['AI 深度识别暂时不可用，已保留模板真实样式作为排版依据'],
      })
    }
  } catch (error) {
    console.error('模板格式识别失败:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : '模板格式识别失败' },
      { status: 500 },
    )
  }
}
