"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { AlertCircle, CheckCircle, FileText, Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Navbar } from "@/components/navbar"
import {
  base64ToDocxBlob,
  deletePendingJob,
  getPendingJob,
  storeGeneratedDocument,
} from "@/lib/generated-document-storage"
import { getCurrentHistoryUserId } from "@/lib/history-service"
import { saveHistoryRecord } from "@/lib/user-database"
import { useLanguage } from "@/lib/language-context"

const systemTemplateNames: Record<string, string> = {
  'ieee-conference': 'IEEE Conference 2024',
  icee: 'ICEE / ICCE 2026',
  iceel: 'ICEEL',
  'gccce-en': 'GCCCE 2026 English',
}

type ProcessResult = {
  success?: boolean
  processId?: string
  fileName?: string
  fileBase64?: string
  fileBlob?: Blob
  mode?: string
  recognizedData?: any
  formattingInstructions?: any
  qualityReport?: any
}

async function readProcessResult(response: Response): Promise<ProcessResult> {
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/vnd.stylegpt.document-stream')) {
    return response.json()
  }

  const payload = await response.arrayBuffer()
  if (payload.byteLength < 4) throw new Error('排版服务返回的文档数据不完整')
  const metadataLength = new DataView(payload).getUint32(0, false)
  const documentOffset = 4 + metadataLength
  if (metadataLength <= 0 || documentOffset >= payload.byteLength) {
    throw new Error('排版服务返回的文档数据无效')
  }
  const metadata = JSON.parse(new TextDecoder().decode(payload.slice(4, documentOffset))) as ProcessResult
  return {
    ...metadata,
    fileBlob: new Blob([payload.slice(documentOffset)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
  }
}

function createHistoryDescription(job: {
  template?: string | null
  templateFile?: File | null
  formatDescription: string
}) {
  if (job.templateFile) return `已按上传模板 ${job.templateFile.name} 完成排版`
  if (job.template && systemTemplateNames[job.template]) {
    return `已套用 ${systemTemplateNames[job.template]} 模板`
  }
  const description = job.formatDescription.replace(/\s+/g, ' ').trim()
  return description.length > 72 ? `${description.slice(0, 72)}…` : description || '已按自定义格式要求完成排版'
}

function ProcessingContent() {
  const { language, tr } = useLanguage()
  const localizedSteps = [
    tr('读取并解析文档内容', 'Read and parse document content'),
    tr('AI 识别文章结构', 'Recognize document structure with AI'),
    tr('分析排版要求', 'Analyze formatting requirements'),
    tr('生成排版后的 Word 文档', 'Generate the formatted Word document'),
    tr('准备在线编辑器', 'Prepare the online editor'),
  ]
  const searchParams = useSearchParams()
  const jobId = searchParams.get('jobId')
  const startedRef = useRef(false)
  const [fileName, setFileName] = useState(tr('文档.docx', 'document.docx'))
  const [progress, setProgress] = useState(4)
  const [status, setStatus] = useState<'processing' | 'failed'>('processing')
  const [message, setMessage] = useState(tr('正在读取排版任务…', 'Reading the formatting job…'))

  // 独立于请求副作用运行，避免 React Strict Mode 第一次清理时把进度动画永久停止。
  useEffect(() => {
    if (status !== 'processing') return
    const timer = window.setInterval(() => {
      setProgress(current => {
        if (current >= 92) return current
        const next = Math.min(92, current + (current < 35 ? 5 : current < 70 ? 3 : 1))
        if (next === 92) {
          setMessage(tr('服务器仍在生成最终 Word 文档，请勿关闭页面…', 'The server is still generating the final Word document. Please keep this page open…'))
        }
        return next
      })
    }, 900)
    return () => window.clearInterval(timer)
  }, [status])

  useEffect(() => {
    if (!jobId) {
      setStatus('failed')
      setMessage(tr('没有找到排版任务，请返回上传页面重新开始', 'No formatting job was found. Please return to the upload page.'))
      return
    }
    if (startedRef.current) return
    startedRef.current = true

    const startedAt = Date.now()

    const run = async () => {
      try {
        const job = await getPendingJob(jobId)
        if (!job) throw new Error(tr('排版任务不存在或已过期，请重新上传文档', 'The formatting job is missing or expired. Please upload the document again.'))
        setFileName(job.file.name)
        setMessage(tr('正在调用 AI 分析文章结构与格式要求…', 'AI is analyzing the document structure and formatting requirements…'))

        const formData = new FormData()
        formData.append('file', job.file)
        formData.append('formatDescription', job.formatDescription)
        if (job.template) formData.append('template', job.template)
        if (job.templateFile) formData.append('templateFile', job.templateFile)
        if (job.templateRules) formData.append('templateRules', JSON.stringify(job.templateRules))

        const controller = new AbortController()
        const timeout = window.setTimeout(() => controller.abort(), 285_000)
        const response = await fetch('/api/process', { method: 'POST', body: formData, signal: controller.signal })
          .finally(() => window.clearTimeout(timeout))
        if (!response.ok) {
          if (response.status === 413) {
            throw new Error(tr('文档和模板合计超过 Vercel 4.5 MB 上传限制，请压缩图片或使用更小的文件', 'The document and template exceed Vercel’s 4.5 MB upload limit. Compress images or use smaller files.'))
          }
          if (response.status === 504) {
            throw new Error(tr('线上排版超过 Vercel 函数执行时限，请确认已启用 Fluid Compute 后重试', 'Formatting exceeded the Vercel Function duration. Enable Fluid Compute and try again.'))
          }
          const responseCopy = response.clone()
          const body = await response.json().catch(async () => ({ error: await responseCopy.text().catch(() => '') }))
          const serverMessage = typeof body.error === 'string' ? body.error : ''
          throw new Error(serverMessage || (language === 'en' ? `Formatting service error (${response.status})` : `排版服务返回错误 (${response.status})`))
        }

        const result = await readProcessResult(response)
        if (!result.success || !result.processId || (!result.fileBlob && !result.fileBase64)) {
          throw new Error(tr('排版服务没有返回有效文档', 'The formatting service did not return a valid document'))
        }

        setProgress(96)
        setMessage(tr('正在建立可编辑预览并保存历史记录…', 'Preparing the editable preview and saving the history record…'))
        const blob = result.fileBlob || base64ToDocxBlob(result.fileBase64!)
        const outputFileName = result.fileName || job.file.name.replace(/\.docx$/i, '_formatted.docx')
        await storeGeneratedDocument({
          id: result.processId,
          fileName: outputFileName,
          blob,
          createdAt: new Date().toISOString(),
          formattingInstructions: result.formattingInstructions || null,
          parsedContent: result.recognizedData || null,
          qualityReport: result.qualityReport || null,
        })

        const completedAt = new Date().toISOString()
        const processingResult = {
          processId: result.processId,
          generatedDocumentId: result.processId,
          fileName: job.file.name,
          formattedFile: outputFileName,
          generationMode: result.mode,
          parsedContent: result.recognizedData || null,
          formattingInstructions: result.formattingInstructions || null,
          qualityReport: result.qualityReport || null,
          formatDescription: job.formatDescription,
          status: 'completed',
          completedAt,
        }
        localStorage.setItem('currentProcessId', result.processId)
        localStorage.setItem('currentFileName', job.file.name)
        localStorage.setItem('processingResult', JSON.stringify(processingResult))

        saveHistoryRecord({
          id: result.processId,
          userId: getCurrentHistoryUserId(),
          title: job.file.name.replace(/\.docx$/i, ''),
          description: createHistoryDescription(job),
          format: job.template || job.templateFile ? '模板套用' : '智能排版',
          status: 'completed',
          fileType: 'Word 文档',
          duration: `${Math.max(1, Math.round((Date.now() - startedAt) / 1000))}秒`,
          createdAt: job.createdAt,
          completedAt,
          canDownload: true,
          icon: '📄',
          documentId: result.processId,
          fileName: outputFileName,
        })

        await deletePendingJob(jobId)
        setProgress(100)
        setMessage(tr('排版完成，正在打开编辑器…', 'Formatting complete. Opening the editor…'))
        window.setTimeout(() => {
          window.location.href = `/preview?processId=${result.processId}`
        }, 700)
      } catch (error) {
        const errorMessage = error instanceof DOMException && error.name === 'AbortError'
          ? tr('处理时间超过 4 分 45 秒，请缩短文档后重试，或检查 Vercel Functions 是否启用了 Fluid Compute', 'Processing exceeded 4 minutes 45 seconds. Try a shorter document or verify that Fluid Compute is enabled for Vercel Functions.')
          : error instanceof Error ? error.message : tr('文档处理失败', 'Document processing failed')
        console.error('排版任务失败:', error)
        setStatus('failed')
        setMessage(errorMessage)
        saveHistoryRecord({
          id: jobId,
          userId: getCurrentHistoryUserId(),
          title: fileName.replace(/\.docx$/i, ''),
          description: errorMessage,
          format: '智能排版',
          status: 'failed',
          fileType: 'Word 文档',
          duration: `${Math.max(1, Math.round((Date.now() - startedAt) / 1000))}秒`,
          createdAt: new Date(startedAt).toISOString(),
          canDownload: false,
          icon: '📄',
        })
      }
    }

    run()
  }, [jobId])

  const activeStep = Math.min(localizedSteps.length - 1, Math.floor(progress / 20))

  return (
    <div className="min-h-screen bg-[#f5f7f8]">
      <Navbar />
      <main className="mx-auto max-w-4xl px-6 py-16">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00796B]/10">
            {status === 'failed' ? <AlertCircle className="h-8 w-8 text-red-500" /> : <Sparkles className="h-8 w-8 text-[#00796B]" />}
          </div>
          <h1 className="text-3xl font-bold text-gray-900">
            {status === 'failed' ? tr('智能排版失败', 'Formatting Failed') : tr('智能排版处理中', 'Formatting in Progress')}
          </h1>
          <p className="mt-3 text-gray-500">{fileName}</p>
        </div>

        <Card className="border border-gray-100 shadow-sm">
          <CardContent className="p-8 md:p-10">
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="font-medium text-gray-700">{message}</span>
              <span className="font-semibold text-[#00796B]">{progress}%</span>
            </div>
            <Progress value={progress} className="mb-10 h-3" />

            <div className="space-y-3">
              {localizedSteps.map((step, index) => {
                const completed = progress >= (index + 1) * 20
                const active = status === 'processing' && index === activeStep
                return (
                  <div key={step} className={`flex items-center gap-4 rounded-xl border p-4 ${active ? 'border-[#4DB6AC] bg-[#4DB6AC]/5' : 'border-gray-100'}`}>
                    {completed ? (
                      <CheckCircle className="h-5 w-5 shrink-0 text-[#4DB6AC]" />
                    ) : active ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#00796B]" />
                    ) : (
                      <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-400">{index + 1}</div>
                    )}
                    <span className={completed || active ? 'font-medium text-gray-800' : 'text-gray-400'}>{step}</span>
                  </div>
                )
              })}
            </div>

            {status === 'failed' && (
              <div className="mt-8 flex justify-center">
                <Link href="/upload"><Button>{tr('返回重新上传', 'Return to Upload')}</Button></Link>
              </div>
            )}
          </CardContent>
        </Card>
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-gray-400">
          <FileText className="h-4 w-4" />
          {tr('页面会在处理完成后自动进入可编辑预览', 'The editable preview will open automatically when formatting is complete')}
        </div>
      </main>
    </div>
  )
}

export default function ProcessingPage() {
  return <Suspense fallback={<div className="p-12 text-center">Loading formatting job…</div>}><ProcessingContent /></Suspense>
}
