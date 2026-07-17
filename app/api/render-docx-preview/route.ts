import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

export const runtime = 'nodejs'
export const maxDuration = 120

const execFileAsync = promisify(execFile)
let libreOfficeAvailability: Promise<boolean> | undefined

function hasLibreOffice() {
  if (!libreOfficeAvailability) {
    const soffice = process.env.SOFFICE_PATH || 'soffice'
    libreOfficeAvailability = execFileAsync(soffice, ['--headless', '--version'], {
      timeout: 5_000,
      maxBuffer: 256 * 1024,
    }).then(() => true).catch(() => false)
  }
  return libreOfficeAvailability
}

export async function GET() {
  return Response.json({ renderer: await hasLibreOffice() ? 'libreoffice' : 'browser' }, {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  })
}

function safeBaseName(name: string) {
  const value = path.basename(name).replace(/\.docx$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_')
  return value || 'formatted_document'
}

export async function POST(request: Request) {
  let workDir = ''
  try {
    if (!await hasLibreOffice()) {
      return Response.json({
        error: '服务器未安装 LibreOffice，请使用浏览器 DOCX 预览',
        code: 'BROWSER_PREVIEW_REQUIRED',
      }, { status: 501 })
    }
    const formData = await request.formData()
    const file = formData.get('file') as File | null
    if (!file || !file.name.toLowerCase().endsWith('.docx')) {
      return Response.json({ error: '请选择 DOCX 文档进行最终预览' }, { status: 400 })
    }
    if (file.size > 50 * 1024 * 1024) {
      return Response.json({ error: '预览文档不能超过 50 MB' }, { status: 400 })
    }

    workDir = await mkdtemp(path.join(os.tmpdir(), 'stylegpt-preview-'))
    const baseName = safeBaseName(file.name)
    const docxPath = path.join(workDir, `${baseName}.docx`)
    const pdfPath = path.join(workDir, `${baseName}.pdf`)
    await writeFile(docxPath, Buffer.from(await file.arrayBuffer()))

    const soffice = process.env.SOFFICE_PATH || 'soffice'
    await execFileAsync(soffice, [
      '--headless',
      '--convert-to', 'pdf',
      '--outdir', workDir,
      docxPath,
    ], {
      timeout: 90_000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        HOME: workDir,
      },
    })

    const pdf = await readFile(pdfPath)
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${baseName}.pdf"`,
        'Cache-Control': 'no-store, max-age=0',
      },
    })
  } catch (error) {
    console.error('最终 DOCX 预览渲染失败:', error)
    const message = error instanceof Error && /ENOENT/.test(error.message)
      ? '服务器未安装 LibreOffice，暂时无法生成与下载文件一致的最终预览'
      : error instanceof Error ? error.message : '最终预览生成失败'
    return Response.json({ error: message }, { status: 500 })
  } finally {
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
