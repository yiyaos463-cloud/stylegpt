import JSZip from 'jszip'

const SOURCE_EXTENSIONS = new Set(['tex', 'cls', 'sty', 'bst'])
const MAX_SOURCE_FILES = 200
const MAX_FILE_CHARACTERS = 600_000
const MAX_TOTAL_CHARACTERS = 2_000_000

export interface LatexProjectSource {
  path: string
  extension: string
  content: string
}

export interface LatexProject {
  mainFile: string
  sources: LatexProjectSource[]
  combinedSource: string
  warnings: string[]
}

function extensionOf(path: string) {
  return path.toLowerCase().split('.').pop() || ''
}

function safeArchivePath(path: string) {
  const normalized = path.replace(/\\/g, '/')
  return normalized
    && !normalized.startsWith('/')
    && !normalized.split('/').includes('..')
    && !normalized.includes('\0')
}

function mainScore(source: LatexProjectSource) {
  let score = 0
  if (/\\documentclass\b/i.test(source.content)) score += 100
  if (/\\begin\s*\{document\}/i.test(source.content)) score += 60
  if (/\\end\s*\{document\}/i.test(source.content)) score += 20
  if (/(?:^|\/)(?:main|paper|manuscript|article|template)\.tex$/i.test(source.path)) score += 20
  score -= source.path.split('/').length * 2
  return score
}

/** Safely read the formatting sources from a complete LaTeX ZIP project. */
export async function readLatexProject(file: File): Promise<LatexProject> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer(), { checkCRC32: true })
  const candidates = Object.values(zip.files)
    .filter(entry => !entry.dir && safeArchivePath(entry.name) && SOURCE_EXTENSIONS.has(extensionOf(entry.name)))

  if (candidates.length === 0) throw new Error('ZIP 中没有找到 .tex、.cls、.sty 或 .bst 文件')
  if (candidates.length > MAX_SOURCE_FILES) throw new Error(`LaTeX 工程源码文件过多（最多 ${MAX_SOURCE_FILES} 个）`)

  const warnings: string[] = []
  const sources: LatexProjectSource[] = []
  let totalCharacters = 0
  for (const entry of candidates) {
    const content = await entry.async('string')
    if (content.length > MAX_FILE_CHARACTERS) {
      throw new Error(`源码文件 ${entry.name} 过大，无法安全分析`)
    }
    totalCharacters += content.length
    if (totalCharacters > MAX_TOTAL_CHARACTERS) {
      throw new Error('LaTeX 工程解压后的源码总量过大，无法安全分析')
    }
    sources.push({ path: entry.name, extension: extensionOf(entry.name), content })
  }

  const texSources = sources.filter(source => source.extension === 'tex')
  if (texSources.length === 0) throw new Error('ZIP 中缺少主 .tex 文件')
  const ranked = texSources
    .map(source => ({ source, score: mainScore(source) }))
    .sort((left, right) => right.score - left.score || left.source.path.localeCompare(right.source.path))
  const main = ranked[0]
  if (main.score < 100) warnings.push('未找到包含 documentclass 的明确主文件，已选择最可能的 .tex 文件')

  const ordered = [
    main.source,
    ...sources.filter(source => source !== main.source && ['cls', 'sty'].includes(source.extension)),
    ...sources.filter(source => source !== main.source && !['cls', 'sty'].includes(source.extension)),
  ]
  const combinedSource = ordered
    .map(source => `\n% ===== StyleGPT source: ${source.path} =====\n${source.content}`)
    .join('\n')

  return {
    mainFile: main.source.path,
    sources,
    combinedSource,
    warnings,
  }
}

