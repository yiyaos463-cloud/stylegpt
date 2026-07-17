"use client"

import { useEffect, useRef, useState } from "react"
import type { CSSProperties } from "react"
import Link from "next/link"
import { ArrowLeft, Check, Download, Eye, FileText, Loader2, Pencil, Save, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BrowserDocxPreview } from "@/components/browser-docx-preview"
import { useToast } from "@/lib/toast"
import { getGeneratedDocument, storeGeneratedDocument, type StoredGeneratedDocument } from "@/lib/generated-document-storage"
import { applyEditorHtmlToDocx, type DocumentFormatSettings } from "@/lib/docx-format-editor"
import { useLanguage } from "@/lib/language-context"

interface ProcessingResult {
  processId?: string
  generatedDocumentId?: string
  fileName?: string
  formattedFile?: string
  formattingInstructions?: any
  parsedContent?: any
  completedAt?: string
  qualityReport?: { passed?: boolean; score?: number; iterations?: number }
}

const initialSettings: DocumentFormatSettings = {
  fontSize: 12,
  fontFamily: 'Times New Roman',
  isBold: false,
  isItalic: false,
  isUnderline: false,
  textAlign: 'justify',
  lineSpacing: 1.5,
  paragraphSpacing: 6,
  indentLevel: 0,
  textColor: '#000000',
  backgroundColor: '#FFFFFF',
  headingLevel: 0,
  pageMarginTop: 2.54,
  pageMarginBottom: 2.54,
  pageMarginLeft: 2.54,
  pageMarginRight: 2.54,
}

function parseNumber(value: unknown, fallback: number): number {
  const parsed = Number.parseFloat(String(value || '').replace(/[^\d.]/g, ''))
  return Number.isFinite(parsed) ? parsed : fallback
}

function normalizedContentText(value: string): string {
  return value.replace(/^[\d.、\s]+/, '').replace(/\s+/g, ' ').replace(/[：:。.]$/, '').trim().toLowerCase()
}

function isAuthorsBackgroundText(value: string): boolean {
  const withoutNumber = value.replace(/^\s*(?:\[\s*\d+\s*\]|\(?\d+\)?[.)])\s*/, '')
  return /^authors?[\u2019']?\s+background\b/i.test(withoutNumber)
}

function prepareEditorHtml(html: string, parsedContent: any, doubleColumn: boolean): string {
  const documentHtml = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html')
  const root = documentHtml.querySelector('main')!
  const title = normalizedContentText(parsedContent?.title || '')
  const authorText = normalizedContentText((parsedContent?.authors || []).join(' '))
  const abstractText = normalizedContentText(parsedContent?.abstract || '')
  const keywordText = normalizedContentText((parsedContent?.keywords || []).join(' '))
  const references = (parsedContent?.references || []).map((entry: string) => normalizedContentText(entry))
  const sections = new Map<string, number>((parsedContent?.sections || []).map((section: any) => [
    normalizedContentText(section.title || ''), Number(section.level) || 1,
  ]))

  const sourceBlocks = Array.from(root.querySelectorAll<HTMLElement>(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > p, :scope > div, :scope > blockquote, :scope > ul > li, :scope > ol > li'))
  sourceBlocks.forEach((element, sourceIndex) => element.dataset.sourceIndex = String(sourceIndex))

  Array.from(root.children).forEach(element => {
    const value = normalizedContentText(element.textContent || '')
    const compactValue = value.replace(/[^\p{L}\p{N}]+/gu, '')
    const compactAuthors = authorText.replace(/[^\p{L}\p{N}]+/gu, '')
    const compactAbstract = abstractText.replace(/[^\p{L}\p{N}]+/gu, '')
    const compactKeywords = keywordText.replace(/[^\p{L}\p{N}]+/gu, '')
    const isAuthors = Boolean(compactAuthors && compactValue && (compactAuthors.includes(compactValue) || compactValue.includes(compactAuthors)))
    const isAbstract = Boolean(compactAbstract && compactValue.length > 30 && (compactAbstract.includes(compactValue) || compactValue.includes(compactAbstract)))
    const isKeywords = Boolean(compactKeywords && compactValue && (compactKeywords.includes(compactValue) || compactValue.includes(compactKeywords)))
    const isReference = references.some((reference: string) => {
      const compactReference = reference.replace(/[^\p{L}\p{N}]+/gu, '')
      return compactReference.length > 10 && compactValue.length > 10
        && (compactReference.includes(compactValue) || compactValue.includes(compactReference))
    })
    let tag: 'h1' | 'h2' | 'h3' | undefined
    if (title && value === title) tag = 'h1'
    else if (sections.has(value)) tag = (sections.get(value) || 1) >= 2 ? 'h3' : 'h2'
    if (tag && element.tagName.toLowerCase() !== tag) {
      const replacement = documentHtml.createElement(tag)
      replacement.innerHTML = element.innerHTML
      replacement.setAttribute('style', element.getAttribute('style') || '')
      if ((element as HTMLElement).dataset.sourceIndex) replacement.dataset.sourceIndex = (element as HTMLElement).dataset.sourceIndex
      if (isAuthors) replacement.setAttribute('data-role', 'authors')
      if (isAbstract) replacement.setAttribute('data-role', 'abstract')
      if (isKeywords) replacement.setAttribute('data-role', 'keywords')
      element.replaceWith(replacement)
    }
    if (isAuthors && !tag) {
      element.setAttribute('data-role', 'authors')
    }
    if (isAbstract && !tag) element.setAttribute('data-role', 'abstract')
    if (isKeywords && !tag) element.setAttribute('data-role', 'keywords')
    if (isReference && !tag) element.setAttribute('data-role', 'reference')
  })

  if (doubleColumn) {
    const children = Array.from(root.children) as HTMLElement[]
    children.forEach(element => {
      if (element.tagName.toLowerCase() === 'h1' || element.dataset.role === 'authors') element.style.columnSpan = 'all'
    })
  }
  return root.innerHTML
}

async function renderFinalDocxPreview(blob: Blob, fileName: string): Promise<Blob | null> {
  const capabilityResponse = await fetch('/api/render-docx-preview', { cache: 'no-store' })
  const capability = await capabilityResponse.json().catch(() => ({}))
  if (!capabilityResponse.ok || capability.renderer !== 'libreoffice') return null

  const formData = new FormData()
  formData.append('file', new File([blob], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }))
  const response = await fetch('/api/render-docx-preview', { method: 'POST', body: formData })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `最终预览生成失败 (${response.status})`)
  }
  return response.blob()
}

export default function PreviewPage() {
  const { showToast } = useToast()
  const { language, tr } = useLanguage()
  const editorRef = useRef<HTMLDivElement>(null)
  const documentRef = useRef<StoredGeneratedDocument | null>(null)
  const baseDocumentBlobRef = useRef<Blob | null>(null)
  const [result, setResult] = useState<ProcessingResult>({})
  const [editorHtml, setEditorHtml] = useState('')
  const [settings, setSettings] = useState(initialSettings)
  const [baseSettings, setBaseSettings] = useState(initialSettings)
  const [isLoading, setIsLoading] = useState(true)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [viewMode, setViewMode] = useState<'exact' | 'edit'>('exact')
  const [previewPdfUrl, setPreviewPdfUrl] = useState('')
  const [browserPreviewBlob, setBrowserPreviewBlob] = useState<Blob | null>(null)
  const [isRenderingPreview, setIsRenderingPreview] = useState(false)
  const [previewError, setPreviewError] = useState('')

  const updateExactPreview = async (blob: Blob, fileName: string) => {
    setIsRenderingPreview(true)
    setPreviewError('')
    setBrowserPreviewBlob(null)
    try {
      const pdf = await renderFinalDocxPreview(blob, fileName)
      if (pdf) {
        setPreviewPdfUrl(currentUrl => {
          if (currentUrl) URL.revokeObjectURL(currentUrl)
          return URL.createObjectURL(pdf)
        })
      } else {
        setPreviewPdfUrl(currentUrl => {
          if (currentUrl) URL.revokeObjectURL(currentUrl)
          return ''
        })
        setBrowserPreviewBlob(blob)
      }
    } catch (error) {
      console.warn('服务器 PDF 预览不可用，改用浏览器 DOCX 预览:', error)
      setPreviewPdfUrl(currentUrl => {
        if (currentUrl) URL.revokeObjectURL(currentUrl)
        return ''
      })
      setBrowserPreviewBlob(blob)
    } finally {
      setIsRenderingPreview(false)
    }
  }

  useEffect(() => {
    return () => {
      if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl)
    }
  }, [previewPdfUrl])

  useEffect(() => {
    const load = async () => {
      try {
        const processId = new URLSearchParams(window.location.search).get('processId') || localStorage.getItem('currentProcessId')
        if (!processId) throw new Error(tr('没有找到可编辑的排版文档', 'No editable formatted document was found'))

        const savedResult = JSON.parse(localStorage.getItem('processingResult') || '{}') as ProcessingResult
        const stored = await getGeneratedDocument(processId)
        if (!stored) throw new Error(tr('排版文档已过期，请重新上传处理', 'The formatted document has expired. Please upload it again.'))
        documentRef.current = stored
        baseDocumentBlobRef.current = stored.blob
        await updateExactPreview(stored.blob, stored.fileName)

        const currentResult = savedResult.processId === processId
          ? { ...savedResult, formattingInstructions: savedResult.formattingInstructions || stored.formattingInstructions }
          : {
              processId,
              generatedDocumentId: processId,
              fileName: stored.fileName,
              formattedFile: stored.fileName,
              formattingInstructions: stored.formattingInstructions,
              parsedContent: stored.parsedContent,
              qualityReport: stored.qualityReport,
            }
        setResult(currentResult)

        const body = currentResult.formattingInstructions?.formattingInstructions?.body || {}
        const margins = currentResult.formattingInstructions?.formattingInstructions?.margins || {}
        const loadedSettings = {
          ...initialSettings,
          fontSize: parseNumber(body.fontSize, initialSettings.fontSize),
          fontFamily: body.fontFamily || initialSettings.fontFamily,
          textAlign: ['left', 'center', 'right', 'justify'].includes(body.alignment) ? body.alignment : initialSettings.textAlign,
          lineSpacing: parseNumber(body.lineSpacing, initialSettings.lineSpacing),
          paragraphSpacing: parseNumber(body.paragraphSpacing, initialSettings.paragraphSpacing),
          pageMarginTop: parseNumber(margins.top, initialSettings.pageMarginTop),
          pageMarginBottom: parseNumber(margins.bottom, initialSettings.pageMarginBottom),
          pageMarginLeft: parseNumber(margins.left, initialSettings.pageMarginLeft),
          pageMarginRight: parseNumber(margins.right, initialSettings.pageMarginRight),
          ...(stored.editorSettings || {}),
        } as DocumentFormatSettings
        setSettings(loadedSettings)
        setBaseSettings(loadedSettings)

        const doubleColumn = currentResult.formattingInstructions?.formattingInstructions?.page?.columns === 'double'
        const parsedContent = currentResult.parsedContent || stored.parsedContent
        if (stored.editorHtml) {
          setEditorHtml(prepareEditorHtml(stored.editorHtml, parsedContent, doubleColumn))
        } else {
          const mammoth = await import('mammoth')
          const converted = await mammoth.convertToHtml({ arrayBuffer: await stored.blob.arrayBuffer() })
          setEditorHtml(prepareEditorHtml(converted.value || `<p>${tr('文档内容为空', 'The document is empty')}</p>`, parsedContent, doubleColumn))
        }
      } catch (error) {
        console.error('加载编辑器失败:', error)
        showToast(error instanceof Error ? error.message : tr('加载编辑器失败', 'Could not load the editor'), 'error')
      } finally {
        setIsLoading(false)
      }
    }
    load()
  }, [showToast])

  const currentHtml = () => editorRef.current?.innerHTML || editorHtml

  const buildCurrentDocument = async () => {
    if (!documentRef.current) throw new Error(tr('没有可编辑的 Word 文档', 'No editable Word document was found'))
    return applyEditorHtmlToDocx(baseDocumentBlobRef.current || documentRef.current.blob, currentHtml())
  }

  const saveDocument = async () => {
    if (!documentRef.current) return
    setIsSaving(true)
    try {
      const blob = await buildCurrentDocument()
      const updated = {
        ...documentRef.current,
        blob,
        editorHtml: currentHtml(),
        editorSettings: settings,
        formattingInstructions: result.formattingInstructions || documentRef.current.formattingInstructions,
      }
      await storeGeneratedDocument(updated)
      documentRef.current = updated
      setIsDirty(false)
      await updateExactPreview(blob, updated.fileName)
      setViewMode('exact')
      showToast(tr('已保存，并已按最终 Word 文件刷新预览', 'Saved. The preview has been refreshed from the final Word file.'), 'success')
    } catch (error) {
      console.error('保存文档失败:', error)
      showToast(tr(`保存失败：${error instanceof Error ? error.message : '未知错误'}`, `Save failed: ${error instanceof Error ? error.message : 'Unknown error'}`), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const downloadDocument = async () => {
    try {
      showToast(tr('正在准备与最终预览一致的 Word 文档…', 'Preparing the Word document shown in the final preview…'), 'info')
      let blob: Blob
      if (isDirty && documentRef.current) {
        blob = await buildCurrentDocument()
        const updated = {
          ...documentRef.current,
          blob,
          editorHtml: currentHtml(),
          editorSettings: settings,
          formattingInstructions: result.formattingInstructions || documentRef.current.formattingInstructions,
        }
        await storeGeneratedDocument(updated)
        documentRef.current = updated
        setIsDirty(false)
        await updateExactPreview(blob, updated.fileName)
        setViewMode('exact')
      } else {
        if (!documentRef.current) throw new Error(tr('排版文档不存在', 'The formatted document does not exist'))
        blob = documentRef.current.blob
      }
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.formattedFile || documentRef.current?.fileName || 'formatted_document.docx'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      showToast(tr('下载完成；下载文件与“最终预览”来自同一份 DOCX', 'Download complete. The file and final preview use the same DOCX.'), 'success')
    } catch (error) {
      console.error('下载失败:', error)
      showToast(tr(`下载失败：${error instanceof Error ? error.message : '未知错误'}`, `Download failed: ${error instanceof Error ? error.message : 'Unknown error'}`), 'error')
    }
  }

  const formatRules = result.formattingInstructions?.formattingInstructions || {}
  const isDoubleColumn = formatRules.page?.columns === 'double'
  const isLetter = formatRules.page?.size === 'Letter'
  const pageHeight = isLetter ? 1056 : 1123
  const editorStyle: CSSProperties = {
    fontFamily: baseSettings.fontFamily === 'SimSun' ? 'SimSun, 宋体, serif' : baseSettings.fontFamily,
    fontSize: `${baseSettings.fontSize}pt`,
    lineHeight: baseSettings.lineSpacing,
    textAlign: baseSettings.textAlign,
    color: baseSettings.textColor,
    columnCount: isDoubleColumn ? 2 : 1,
    columnGap: isDoubleColumn ? '4.2mm' : undefined,
    minHeight: `calc(${pageHeight}px - ${settings.pageMarginTop + settings.pageMarginBottom}cm)`,
    userSelect: 'text',
    WebkitUserSelect: 'text',
  }
  const titleSize = parseNumber(formatRules.title?.fontSize, baseSettings.fontSize * 1.8)
  const heading1Size = parseNumber(formatRules.headings?.level1?.fontSize, baseSettings.fontSize * 1.35)
  const heading2Size = parseNumber(formatRules.headings?.level2?.fontSize, baseSettings.fontSize * 1.15)
  const titleFont = String(formatRules.title?.fontFamily || baseSettings.fontFamily).replace(/[;{}]/g, '')
  const authorSize = parseNumber(formatRules.authors?.fontSize, baseSettings.fontSize)
  const authorFont = String(formatRules.authors?.fontFamily || baseSettings.fontFamily).replace(/[;{}]/g, '')
  const pageStyle: CSSProperties = {
    paddingTop: `${settings.pageMarginTop}cm`, paddingBottom: `${settings.pageMarginBottom}cm`,
    paddingLeft: `${settings.pageMarginLeft}cm`, paddingRight: `${settings.pageMarginRight}cm`,
  }

  return (
    <div className="min-h-screen bg-[#eef1f3]">
      <header className="flex h-14 items-center justify-between border-b bg-white px-5 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/upload"><Button variant="ghost" size="sm"><ArrowLeft className="mr-2 h-4 w-4" />{tr('返回', 'Back')}</Button></Link>
          <div className="h-6 w-px bg-gray-200" />
          <FileText className="h-5 w-5 text-[#00796B]" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="truncate text-sm font-semibold text-gray-800">{result.fileName || tr('排版文档', 'Formatted Document')}</div>
              {result.qualityReport?.passed && (
                <span className="hidden shrink-0 items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 md:inline-flex" title={tr('最终 DOCX 页面几何校验通过', 'Final DOCX geometry check passed')}>
                  <ShieldCheck className="mr-1 h-3 w-3" />{tr('格式校验通过', 'Format Check Passed')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-xs text-gray-400">
              {isDirty ? tr('有未保存的修改', 'Unsaved changes') : <><Check className="h-3 w-3" />{tr('已保存', 'Saved')}</>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="mr-1 hidden rounded-lg bg-gray-100 p-1 sm:flex">
            <button
              type="button"
              className={`flex items-center rounded-md px-3 py-1.5 text-xs font-medium ${viewMode === 'exact' ? 'bg-white text-[#00796B] shadow-sm' : 'text-gray-500'}`}
              onClick={() => setViewMode('exact')}
            >
              <Eye className="mr-1.5 h-3.5 w-3.5" />{tr('最终预览', 'Final Preview')}
            </button>
            <button
              type="button"
              className={`flex items-center rounded-md px-3 py-1.5 text-xs font-medium ${viewMode === 'edit' ? 'bg-white text-[#00796B] shadow-sm' : 'text-gray-500'}`}
              onClick={() => setViewMode('edit')}
            >
              <Pencil className="mr-1.5 h-3.5 w-3.5" />{tr('在线编辑', 'Edit Online')}
            </button>
          </div>
          <Link href="/history"><Button variant="ghost" size="sm">{tr('历史记录', 'History')}</Button></Link>
          <Button variant="outline" size="sm" onClick={saveDocument} disabled={isSaving || !isDirty}>
            <Save className="mr-2 h-4 w-4" />{isSaving ? tr('保存中…', 'Saving…') : tr('保存', 'Save')}
          </Button>
          <Button size="sm" className="bg-[#00796B] hover:bg-[#00695C]" onClick={downloadDocument} disabled={isLoading}>
            <Download className="mr-2 h-4 w-4" />{tr('下载 Word', 'Download Word')}
          </Button>
        </div>
      </header>

      <main className="px-4 py-10 md:px-10">
        <div className="mx-auto mb-4 flex max-w-[900px] items-center justify-between text-xs text-gray-500">
          <span>{viewMode === 'exact'
            ? browserPreviewBlob
              ? tr('最终 Word 文档 · 浏览器直接渲染', 'Final Word document · rendered directly in your browser')
              : tr('最终文件预览 · 直接由当前 DOCX 渲染', 'Final file preview · rendered directly from the current DOCX')
            : tr('编辑模式 · 修改后保存会重新生成最终预览', 'Edit mode · saving changes regenerates the final preview')}</span>
          <span>{isLetter ? 'US Letter' : 'A4'} · {isDoubleColumn ? tr('双栏', 'Two columns') : tr('单栏', 'Single column')}</span>
        </div>
        {viewMode === 'exact' ? (
          isLoading || isRenderingPreview ? (
            <div className="flex flex-col items-center py-28 text-gray-500">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#00796B]" />
              {tr('正在从最终 Word 文件生成预览…', 'Generating a preview from the final Word document…')}
            </div>
          ) : previewPdfUrl ? (
            <iframe
              title={tr("最终 Word 文件预览", "Final Word file preview")}
              src={previewPdfUrl}
              className="mx-auto h-[calc(100vh-150px)] min-h-[720px] w-full max-w-[900px] rounded-lg border-0 bg-white shadow-[0_4px_24px_rgba(0,0,0,0.12)]"
            />
          ) : browserPreviewBlob ? (
            <BrowserDocxPreview blob={browserPreviewBlob} />
          ) : (
            <div className="mx-auto max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
              <p className="font-medium text-amber-900">{tr('暂时无法生成最终文件预览', 'The final file preview is temporarily unavailable')}</p>
              <p className="mt-2 text-sm leading-6 text-amber-700">{previewError || tr('请稍后重试；下载的 Word 文件不受影响。', 'Please try again later. The downloadable Word file is unaffected.')}</p>
              <Button
                type="button"
                variant="outline"
                className="mt-4 bg-white"
                onClick={() => documentRef.current && void updateExactPreview(documentRef.current.blob, documentRef.current.fileName)}
              >
                {tr('重新生成预览', 'Regenerate Preview')}
              </Button>
            </div>
          )
        ) : isLoading ? (
          <div className="py-24 text-center text-gray-500">{tr('正在准备在线编辑器…', 'Preparing the online editor…')}</div>
        ) : (
          <div className={`mx-auto w-full bg-white shadow-[0_4px_24px_rgba(0,0,0,0.12)] ${isLetter ? 'min-h-[1056px] max-w-[816px]' : 'min-h-[1123px] max-w-[794px]'}`} style={pageStyle}>
            <style>{`
              .document-editor p { margin:0 0 6pt; line-height:.95; text-align:justify; text-indent:.51cm; }
              .document-editor h1 { margin:0 0 12pt; font-size:${titleSize}pt; line-height:1.08; text-align:${formatRules.title?.alignment || 'center'}; font-family:${titleFont}; font-weight:${formatRules.title?.bold === false ? 400 : 700}; column-span:all; }
              .document-editor h2 { margin:10pt 0 4pt; font-family:"Times New Roman", Times, serif; font-size:${heading1Size}pt; line-height:1; text-align:${formatRules.headings?.level1?.alignment || 'left'}; font-weight:${formatRules.headings?.level1?.bold === false ? 400 : 700}; text-transform:uppercase; }
              .document-editor h3 { margin:8pt 0 3pt; font-family:"Times New Roman", Times, serif; font-size:${heading2Size}pt; line-height:1; text-align:${formatRules.headings?.level2?.alignment || 'left'}; font-weight:${formatRules.headings?.level2?.bold === false ? 400 : 700}; font-style:italic; }
              .document-editor [data-role="authors"] { margin:0 0 8pt; font-size:${authorSize}pt; line-height:1.05; text-align:${formatRules.authors?.alignment || 'center'}; text-indent:0; font-family:${authorFont}; font-weight:${formatRules.authors?.bold ? 700 : 400}; column-span:all; }
              .document-editor [data-role="abstract"] { margin:0 0 10pt; font-size:9pt; line-height:1.2; text-indent:.48cm; }
              .document-editor [data-role="keywords"] { margin:0 0 6pt; font-size:9pt; line-height:1.2; text-indent:.48cm; }
              .document-editor [data-role="reference"] { margin:0 0 2.5pt; padding-left:.62cm; font-size:8pt; line-height:9pt; text-align:left; text-indent:-.62cm; }
              .document-editor table { width:fit-content; max-width:100%; margin:4pt auto 8pt; border-collapse:collapse; table-layout:auto; }
              .document-editor th, .document-editor td { padding:1mm 1.5mm; vertical-align:middle; font-size:8pt; line-height:10pt; overflow-wrap:anywhere; }
              .document-editor th { font-weight:700; text-align:center; }
              .document-editor td p, .document-editor th p { margin:0 0 1pt; font-size:8pt; line-height:10pt; text-indent:0; }
              .document-editor p:has(> img:only-child) { margin:4pt 0; text-align:center; text-indent:0; }
              .document-editor img { max-width:100%; height:auto; }
            `}</style>
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              spellCheck
              className="document-editor outline-none"
              style={editorStyle}
              dangerouslySetInnerHTML={{ __html: editorHtml }}
              onInput={() => {
                editorRef.current?.querySelectorAll<HTMLElement>('font[size="7"]').forEach(font => {
                  font.removeAttribute('size')
                  font.style.fontSize = `${settings.fontSize}pt`
                })
                setIsDirty(true)
              }}
            />
          </div>
        )}
      </main>
    </div>
  )
}
