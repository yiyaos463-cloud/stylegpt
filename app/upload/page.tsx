"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import {
  ArrowRight,
  AlertTriangle,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Info,
  LayoutTemplate,
  Loader2,
  Pencil,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Navbar } from "@/components/navbar"
import { useToast } from "@/lib/toast"
import { useLanguage } from "@/lib/language-context"
import {
  deleteFormatTemplate,
  listFormatTemplates,
  storeFormatTemplate,
  storePendingJob,
  type StoredFormatTemplate,
} from "@/lib/generated-document-storage"

type SystemTemplate = {
  id: string
  name: string
  shortName: string
  description: string
  descriptionEn: string
  available: boolean
}

type PreviewState =
  | { kind: "system"; template: SystemTemplate }
  | { kind: "mine"; template: StoredFormatTemplate }
  | null

const systemTemplates: SystemTemplate[] = [
  {
    id: "ieee-conference",
    name: "IEEE Conference 2024",
    shortName: "IEEE",
    description: "A4 · 10pt Times · IEEE 标准双栏",
    descriptionEn: "A4 · 10pt Times · IEEE standard two-column",
    available: true,
  },
  {
    id: "icee",
    name: "ICEE",
    shortName: "ICEE",
    description: "ICCE 2026 官方 Word 指南 · A4 单栏",
    descriptionEn: "Official ICCE 2026 Word guide · A4 single-column",
    available: true,
  },
  {
    id: "iceel",
    name: "ICEEL",
    shortName: "ICEEL",
    description: "ACM 官方 Word 投稿模板 · 单栏",
    descriptionEn: "Official ACM Word submission template · single-column",
    available: true,
  },
  {
    id: "gccce-en",
    name: "GCCCE 2026 English",
    shortName: "GCCCE",
    description: "Official English Word template · Times · double-blind",
    descriptionEn: "Official English Word template · Times · double-blind",
    available: true,
  },
]

const templateExtensions = ["docx", "zip", "tex", "tes", "cls", "pdf"]

function fileExtension(fileName: string) {
  return fileName.toLowerCase().split(".").pop() || ""
}

function UploadContent() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [formatDescription, setFormatDescription] = useState("")
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const [selectedFormatFile, setSelectedFormatFile] = useState<File | null>(null)
  const [uploadedTemplates, setUploadedTemplates] = useState<StoredFormatTemplate[]>([])
  const [uploadProgress, setUploadProgress] = useState(0)
  const [isProcessing, setIsProcessing] = useState(false)
  const [systemOpen, setSystemOpen] = useState(true)
  const [mineOpen, setMineOpen] = useState(true)
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState("")
  const [preview, setPreview] = useState<PreviewState>(null)
  const [isTemplateStoreReady, setIsTemplateStoreReady] = useState(false)
  const [recognizedTemplateRules, setRecognizedTemplateRules] = useState<StoredFormatTemplate["recognizedRules"]>(undefined)
  const [isAnalyzingTemplate, setIsAnalyzingTemplate] = useState(false)
  const [templateAnalysisMessage, setTemplateAnalysisMessage] = useState("")
  const [formatInputMode, setFormatInputMode] = useState<"instruction" | "template">("instruction")
  const [showRecognizedDetails, setShowRecognizedDetails] = useState(false)
  const [templateToDelete, setTemplateToDelete] = useState<StoredFormatTemplate | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const formatFileInputRef = useRef<HTMLInputElement>(null)
  const { showToast } = useToast()
  const { language, tr } = useLanguage()

  useEffect(() => {
    let active = true
    listFormatTemplates()
      .then((templates) => {
        if (active) setUploadedTemplates(templates)
      })
      .catch((error) => console.error("读取我的模板失败:", error))
      .finally(() => {
        if (active) setIsTemplateStoreReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!selectedFile) return
    let progress = 0
    const interval = window.setInterval(() => {
      progress += 10
      setUploadProgress(progress)
      if (progress >= 100) window.clearInterval(interval)
    }, 80)
    return () => window.clearInterval(interval)
  }, [selectedFile])

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) setSelectedFile(file)
  }

  const saveUploadedTemplate = async (file: File) => {
    const existing = uploadedTemplates.find((template) => template.file.name === file.name)
    const template: StoredFormatTemplate = {
      id: existing?.id || `template_${crypto.randomUUID()}`,
      name: existing?.name || file.name,
      file,
      uploadedAt: new Date().toISOString(),
    }
    await storeFormatTemplate(template)
    setUploadedTemplates((current) => [template, ...current.filter((item) => item.id !== template.id)])
    return template
  }

  const handleFormatFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    const extension = fileExtension(file.name)
    if (extension === "txt") {
      setFormatInputMode("instruction")
      setSelectedTemplate(null)
      setSelectedFormatFile(null)
      const reader = new FileReader()
      reader.onload = (readEvent) => {
        const content = String(readEvent.target?.result || "")
        setFormatDescription((current) => `${current}${current.trim() ? "\n\n" : ""}${content}`)
      }
      reader.readAsText(file, "UTF-8")
      showToast(tr("已读取格式说明文件", "Formatting instructions loaded"), "success")
      event.target.value = ""
      return
    }

    if (!templateExtensions.includes(extension)) {
      showToast(tr("请选择 .docx、LaTeX .zip、.tex/.tes、.cls、.pdf 模板或 .txt 格式说明", "Choose a .docx, LaTeX .zip/.tex/.tes/.cls, or .pdf template, or a .txt instruction file"), "warning")
      event.target.value = ""
      return
    }

    setSelectedFormatFile(file)
    setFormatInputMode("template")
    setShowRecognizedDetails(false)
    setSelectedTemplate(null)
    setRecognizedTemplateRules(undefined)
    setIsAnalyzingTemplate(true)
    setTemplateAnalysisMessage(tr("Qwen 正在读取页面、样式、段落、图表与参考文献规则…", "Qwen is reading page, style, paragraph, figure, table, and reference rules…"))

    try {
      let template = await saveUploadedTemplate(file)
      setSelectedTemplate(template.id)
      const formData = new FormData()
      formData.append("templateFile", file)
      const response = await fetch("/api/analyze-template", { method: "POST", body: formData })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success) throw new Error(language === 'en' ? 'Template analysis failed' : (result.error || "模板格式识别失败"))

      template = {
        ...template,
        recognizedDescription: result.formatDescription,
        recognizedRules: result.rules,
        analysisSummary: result.summary,
        analysisConfidence: result.confidence,
        analysisWarnings: result.warnings,
      }
      await storeFormatTemplate(template)
      setUploadedTemplates((current) => [template, ...current.filter((item) => item.id !== template.id)])
      setFormatDescription(result.formatDescription)
      setRecognizedTemplateRules(result.rules)
      setTemplateAnalysisMessage(result.summary || tr("模板格式识别完成", "Template analysis completed"))
      showToast(tr(`已识别格式并保存到“我的模板”：${template.name}`, `Format recognized and saved to My Templates: ${template.name}`), "success")
    } catch (error) {
      console.error("模板识别或保存失败:", error)
      setFormatDescription(tr(`请严格按照模板 ${file.name} 的真实格式要求进行排版`, `Strictly follow the actual formatting requirements of template ${file.name}`))
      setTemplateAnalysisMessage(error instanceof Error ? error.message : tr("模板格式识别失败，可手动填写格式要求", "Template analysis failed; you can enter the requirements manually"))
      showToast(tr("模板已保存，但自动格式识别未完成，可修改格式要求后继续", "The template was saved, but automatic analysis did not finish. You can edit the requirements and continue."), "warning")
    } finally {
      setIsAnalyzingTemplate(false)
    }
    event.target.value = ""
  }

  const chooseSystemTemplate = (template: SystemTemplate) => {
    if (!template.available) return
    setSelectedTemplate(template.id)
    setSelectedFormatFile(null)
    setRecognizedTemplateRules(undefined)
    setTemplateAnalysisMessage("")
    setFormatDescription(
      template.id === "icee"
        ? tr("请严格套用 ICEE / ICCE 2026 官方 Word 作者指南并输出 Word 文档", "Strictly apply the official ICEE / ICCE 2026 Word author guide")
        : template.id === "iceel"
        ? tr("请严格套用 ICEEL 官方 ACM Word 投稿模板的命名样式并输出 Word 文档", "Strictly apply the named styles from the official ICEEL ACM Word submission template")
        : template.id === "gccce-en"
        ? "Please strictly apply the official GCCCE 2026 English Word template in double-blind submission mode"
        : tr("请严格套用 IEEE Conference 2024 系统模板并输出 Word 文档", "Strictly apply the IEEE Conference 2024 system template"),
    )
    showToast(tr(`已选择 ${template.name}`, `${template.name} selected`), "success")
  }

  const chooseMyTemplate = (template: StoredFormatTemplate) => {
    setSelectedTemplate(template.id)
    setSelectedFormatFile(template.file)
    setFormatInputMode("template")
    setShowRecognizedDetails(false)
    setRecognizedTemplateRules(template.recognizedRules)
    setFormatDescription(template.recognizedDescription || tr(`请严格按照模板 ${template.name} 的格式要求进行排版`, `Strictly apply the formatting requirements of template ${template.name}`))
    setTemplateAnalysisMessage(template.analysisSummary || (template.recognizedRules ? tr("已加载保存的模板识别结果", "Saved template analysis loaded") : tr("该模板尚无 AI 识别结果", "This template has not been analyzed yet")))
    showToast(tr(`已选择模板：${template.name}`, `Template selected: ${template.name}`), "success")
  }

  const renameTemplate = async (template: StoredFormatTemplate) => {
    const nextName = editingName.trim()
    if (!nextName) {
      showToast(tr("模板名称不能为空", "Template name cannot be empty"), "warning")
      return
    }
    const updated = { ...template, name: nextName }
    try {
      await storeFormatTemplate(updated)
      setUploadedTemplates((current) => current.map((item) => (item.id === updated.id ? updated : item)))
      setEditingTemplateId(null)
      showToast(tr("模板名称已更新", "Template name updated"), "success")
    } catch (error) {
      console.error("重命名模板失败:", error)
      showToast(tr("模板名称更新失败", "Could not update the template name"), "error")
    }
  }

  const removeTemplate = async () => {
    const template = templateToDelete
    if (!template) return
    try {
      await deleteFormatTemplate(template.id)
      setUploadedTemplates((current) => current.filter((item) => item.id !== template.id))
      if (selectedTemplate === template.id) {
        setSelectedTemplate(null)
        setSelectedFormatFile(null)
        setRecognizedTemplateRules(undefined)
        setTemplateAnalysisMessage("")
      }
      setTemplateToDelete(null)
      showToast(tr("模板已删除", "Template deleted"), "success")
    } catch (error) {
      console.error("删除模板失败:", error)
      showToast(tr("模板删除失败", "Could not delete the template"), "error")
    }
  }

  const handleSubmit = async () => {
    if (isProcessing) return
    if (!selectedFile) {
      showToast(tr("请先选择要排版的文档", "Choose a document to format first"), "warning")
      return
    }
    if (!formatDescription.trim()) {
      showToast(tr("请输入格式要求，或选择一个模板", "Enter formatting requirements or choose a template"), "warning")
      return
    }

    const jobId = crypto.randomUUID()
    setIsProcessing(true)
    try {
      await storePendingJob({
        id: jobId,
        file: selectedFile,
        formatDescription: formatDescription.trim(),
        template: selectedTemplate,
        templateFile: selectedFormatFile,
        templateRules: recognizedTemplateRules,
        createdAt: new Date().toISOString(),
      })
      localStorage.setItem("currentFileName", selectedFile.name)
      window.location.href = `/processing?jobId=${jobId}`
    } catch (error) {
      console.error("创建排版任务失败:", error)
      showToast(tr(`创建排版任务失败: ${error instanceof Error ? error.message : "未知错误"}`, `Could not create the formatting job: ${error instanceof Error ? error.message : "Unknown error"}`), "error")
      setIsProcessing(false)
    }
  }

  const selectedSystemTemplate = systemTemplates.find((template) => template.id === selectedTemplate)
  const activeFormatLabel = selectedFormatFile?.name
    || selectedSystemTemplate?.name
    || (formatDescription.trim() ? tr("自定义文字要求", "Custom instructions") : tr("尚未选择格式", "No format selected"))
  const canStartFormatting = Boolean(selectedFile && formatDescription.trim() && !isProcessing && !isAnalyzingTemplate)

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-gray-50">
      <Navbar />

      <main className="container mx-auto px-4 pb-40 pt-8 sm:px-6 sm:pb-36 sm:pt-12">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex items-center space-x-2 text-sm text-gray-500">
            <Link href="/" className="hover:text-[#FF6F61]">{tr('首页', 'Home')}</Link>
            <ChevronRight className="h-4 w-4" />
            <span className="font-medium text-gray-800">{tr('文档上传', 'Document Upload')}</span>
          </div>

          <div className="space-y-8">
            <Card className="border-0 shadow-lg">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FF6F61]/10">
                    <Upload className="h-6 w-6 text-[#FF6F61]" />
                  </div>
                  <div>
                    <CardTitle>{tr('上传您的文档', 'Upload Your Document')}</CardTitle>
                    <CardDescription>{tr('上传需要重新排版的 Word（.docx）文档', 'Upload the Word (.docx) document you want to format')}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <input ref={fileInputRef} type="file" className="hidden" accept=".docx" onChange={handleFileSelect} />
                <div
                  className="cursor-pointer rounded-xl border-2 border-dashed border-gray-300 p-6 text-center transition-colors hover:border-[#FF6F61] sm:p-8"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {selectedFile ? (
                    <div className="space-y-3">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
                        <CheckCircle className="h-7 w-7 text-green-500" />
                      </div>
                      <div>
                        <p className="font-medium text-gray-800">{selectedFile.name}</p>
                        <p className="mt-1 text-sm text-gray-500">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
                      </div>
                      {uploadProgress < 100 ? (
                        <div className="mx-auto max-w-md">
                          <div className="h-2 overflow-hidden rounded-full bg-gray-200">
                            <div className="h-full rounded-full bg-[#FF6F61] transition-all" style={{ width: `${uploadProgress}%` }} />
                          </div>
                          <p className="mt-2 text-xs text-gray-500">{tr('正在读取…', 'Reading…')} {uploadProgress}%</p>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation()
                            setSelectedFile(null)
                            setUploadProgress(0)
                          }}
                        >
                          <X className="mr-2 h-4 w-4" />{tr('重新选择', 'Choose Again')}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
                        <FileText className="h-7 w-7 text-gray-400" />
                      </div>
                      <p className="text-lg font-medium text-gray-700">{tr('拖放文件到这里', 'Drop your file here')}</p>
                      <p className="mb-4 mt-1 text-sm text-gray-500">{tr('或点击选择文件，最大 50MB', 'or click to choose a file, up to 50 MB')}</p>
                      <Button type="button" className="bg-[#FF6F61] px-8 hover:bg-[#FF6F61]/90">
                        <Upload className="mr-2 h-4 w-4" />{tr('选择文件', 'Choose File')}
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="border-0 shadow-lg">
              <CardHeader className="border-b border-gray-100">
                <div className="flex items-center space-x-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F1C40F]/10">
                    <Settings className="h-6 w-6 text-[#D6A900]" />
                  </div>
                  <div>
                    <CardTitle>{tr('格式要求', 'Formatting Requirements')}</CardTitle>
                    <CardDescription>{tr('选择已有模板，或上传新的格式要求', 'Choose an existing template or upload new requirements')}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-8 pt-6">
                <section aria-labelledby="use-template-heading">
                  <div className="mb-4 flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00796B]/10 text-sm font-bold text-[#00796B]">1</span>
                    <div>
                      <h2 id="use-template-heading" className="font-semibold text-gray-900">{tr('使用模板', 'Use a Template')}</h2>
                      <p className="text-sm text-gray-500">{tr('从系统模板或您保存的模板中选择', 'Choose a system template or one you saved')}</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="overflow-hidden rounded-xl border border-gray-200">
                      <button
                        type="button"
                        aria-expanded={systemOpen}
                        className="flex w-full items-center justify-between bg-gray-50/80 px-5 py-4 text-left hover:bg-gray-100"
                        onClick={() => setSystemOpen((open) => !open)}
                      >
                        <span className="flex items-center gap-3">
                          <LayoutTemplate className="h-5 w-5 text-[#00796B]" />
                          <span>
                            <span className="block font-medium text-gray-900">{tr('系统内置模板', 'System Templates')}</span>
                            <span className="block text-xs text-gray-500">{tr('由 StyleGPT 验证并维护', 'Verified and maintained by StyleGPT')}</span>
                          </span>
                        </span>
                        <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${systemOpen ? "rotate-180" : ""}`} />
                      </button>

                      {systemOpen && (
                        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                          {systemTemplates.map((template) => {
                            const selected = selectedTemplate === template.id && !selectedFormatFile
                            return (
                              <article
                                key={template.id}
                                className={`relative flex min-h-44 flex-col rounded-xl border p-4 transition-all ${
                                  template.available
                                    ? selected
                                      ? "border-[#00796B] bg-[#00796B]/5 ring-1 ring-[#00796B]/20"
                                      : "border-gray-200 bg-white hover:border-[#00796B]/50 hover:shadow-sm"
                                    : "border-dashed border-gray-200 bg-gray-50/70"
                                }`}
                              >
                                <div className="mb-3 flex items-start justify-between gap-2">
                                  <div className={`flex h-10 w-10 items-center justify-center rounded-lg text-xs font-bold ${template.available ? "bg-[#00796B] text-white" : "bg-gray-200 text-gray-500"}`}>
                                    {template.shortName.slice(0, 4)}
                                  </div>
                                  <span className={`rounded-full px-2 py-1 text-[10px] font-medium ${template.available ? "bg-emerald-100 text-emerald-700" : "bg-gray-200 text-gray-500"}`}>
                                    {template.available ? tr("已内置", "Built in") : tr("待添加", "Coming soon")}
                                  </span>
                                </div>
                                <h3 className="text-sm font-semibold text-gray-900">{template.name}</h3>
                                <p className="mt-1 flex-1 text-xs leading-5 text-gray-500">{language === 'zh' ? template.description : template.descriptionEn}</p>
                                <div className="mt-3 flex gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 flex-1 px-2 text-xs"
                                    disabled={!template.available}
                                    onClick={() => setPreview({ kind: "system", template })}
                                  >
                                    <Eye className="mr-1.5 h-3.5 w-3.5" />{tr('预览', 'Preview')}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8 flex-1 bg-[#00796B] px-2 text-xs text-white hover:bg-[#00695C]"
                                    disabled={!template.available}
                                    onClick={() => chooseSystemTemplate(template)}
                                  >
                                    {selected ? <CheckCircle className="mr-1.5 h-3.5 w-3.5" /> : null}
                                    {selected ? tr("已选择", "Selected") : tr("套用", "Apply")}
                                  </Button>
                                </div>
                              </article>
                            )
                          })}
                        </div>
                      )}
                    </div>

                    <div className="overflow-hidden rounded-xl border border-gray-200">
                      <button
                        type="button"
                        aria-expanded={mineOpen}
                        className="flex w-full items-center justify-between bg-gray-50/80 px-5 py-4 text-left hover:bg-gray-100"
                        onClick={() => setMineOpen((open) => !open)}
                      >
                        <span className="flex items-center gap-3">
                          <FolderOpen className="h-5 w-5 text-[#FF6F61]" />
                          <span>
                            <span className="block font-medium text-gray-900">{tr('我的模板', 'My Templates')}</span>
                            <span className="block text-xs text-gray-500">{tr('上传后自动保存，可改名或删除', 'Uploaded templates are saved automatically and can be renamed or deleted')}</span>
                          </span>
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="rounded-full bg-white px-2 py-1 text-xs text-gray-500">{uploadedTemplates.length}</span>
                          <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${mineOpen ? "rotate-180" : ""}`} />
                        </span>
                      </button>

                      {mineOpen && (
                        <div className="p-4">
                          {!isTemplateStoreReady ? (
                            <p className="py-8 text-center text-sm text-gray-400">{tr('正在读取模板…', 'Loading templates…')}</p>
                          ) : uploadedTemplates.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center">
                              <FileText className="mx-auto mb-3 h-10 w-10 text-gray-300" />
                              <p className="text-sm font-medium text-gray-600">{tr('还没有自定义模板', 'No custom templates yet')}</p>
                              <p className="mt-1 text-xs text-gray-400">{tr('在下方“格式上传”选择文件后会自动保存在这里', 'Upload a format file below and it will be saved here automatically')}</p>
                            </div>
                          ) : (
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                              {uploadedTemplates.map((template) => {
                                const selected = selectedTemplate === template.id
                                const editing = editingTemplateId === template.id
                                return (
                                  <article key={template.id} className={`rounded-xl border p-4 ${selected ? "border-[#FF6F61] bg-[#FF6F61]/5" : "border-gray-200"}`}>
                                    <div className="flex items-start gap-3">
                                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                                        <FileText className="h-5 w-5 text-blue-600" />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        {editing ? (
                                          <div className="flex gap-1.5">
                                            <input
                                              autoFocus
                                              value={editingName}
                                              onChange={(event) => setEditingName(event.target.value)}
                                              onKeyDown={(event) => {
                                                if (event.key === "Enter") void renameTemplate(template)
                                                if (event.key === "Escape") setEditingTemplateId(null)
                                              }}
                                              className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-[#FF6F61] focus:outline-none"
                                            />
                                            <button type="button" className="text-xs font-medium text-[#00796B]" onClick={() => void renameTemplate(template)}>{tr('保存', 'Save')}</button>
                                          </div>
                                        ) : (
                                          <h3 className="truncate text-sm font-medium text-gray-900" title={template.name}>{template.name}</h3>
                                        )}
                                        <p className="mt-1 text-xs uppercase text-gray-400">{fileExtension(template.file.name)} · {(template.file.size / 1024).toFixed(0)} KB</p>
                                      </div>
                                    </div>
                                    <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
                                      <div className="flex gap-1">
                                        <button type="button" title={tr("预览模板", "Preview template")} className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-[#00796B]" onClick={() => setPreview({ kind: "mine", template })}>
                                          <Eye className="h-4 w-4" />
                                        </button>
                                        <button
                                          type="button"
                                          title={tr("编辑名称", "Rename template")}
                                          className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-[#00796B]"
                                          onClick={() => {
                                            setEditingTemplateId(template.id)
                                            setEditingName(template.name)
                                          }}
                                        >
                                          <Pencil className="h-4 w-4" />
                                        </button>
                                        <button type="button" title={tr("删除模板", "Delete template")} className="rounded-md p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600" onClick={() => setTemplateToDelete(template)}>
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        className={`rounded-lg px-3 py-1.5 text-xs font-medium ${selected ? "bg-[#FF6F61] text-white" : "border border-[#00796B] text-[#00796B] hover:bg-[#00796B] hover:text-white"}`}
                                        onClick={() => chooseMyTemplate(template)}
                                      >
                                        {selected ? tr("已选择", "Selected") : tr("使用", "Use")}
                                      </button>
                                    </div>
                                  </article>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                <section aria-labelledby="format-upload-heading" className="border-t border-gray-100 pt-8">
                  <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF6F61]/10 text-sm font-bold text-[#FF6F61]">2</span>
                    <div>
                      <h2 id="format-upload-heading" className="font-semibold text-gray-900">{tr('格式上传', 'Provide a Format')}</h2>
                      <p className="text-sm text-gray-500">{tr('选择一种方式即可', 'Choose either method')}</p>
                    </div>
                    </div>
                    <div className="inline-flex rounded-lg bg-gray-100 p-1">
                      <button
                        type="button"
                        className={`rounded-md px-4 py-2 text-sm font-medium transition ${formatInputMode === "instruction" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                        onClick={() => {
                          if (formatInputMode !== "instruction") setFormatDescription("")
                          setFormatInputMode("instruction")
                          setSelectedTemplate(null)
                          setSelectedFormatFile(null)
                          setRecognizedTemplateRules(undefined)
                          setTemplateAnalysisMessage("")
                        }}
                      >
                        {tr('直接输入', 'Enter Instructions')}
                      </button>
                      <button
                        type="button"
                        className={`rounded-md px-4 py-2 text-sm font-medium transition ${formatInputMode === "template" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                        onClick={() => {
                          if (formatInputMode !== "template") {
                            setFormatDescription("")
                            setSelectedTemplate(null)
                            setSelectedFormatFile(null)
                            setRecognizedTemplateRules(undefined)
                            setTemplateAnalysisMessage("")
                          }
                          setFormatInputMode("template")
                        }}
                      >
                        {tr('上传模板', 'Upload Template')}
                      </button>
                    </div>
                  </div>

                  {formatInputMode === "instruction" ? (
                    <div>
                      <label htmlFor="format-description" className="sr-only">{tr('格式要求', 'Formatting requirements')}</label>
                      <textarea
                        id="format-description"
                        className="h-36 w-full resize-y rounded-xl border border-gray-300 p-4 text-sm leading-6 focus:border-transparent focus:ring-2 focus:ring-[#FF6F61]"
                        placeholder={tr('例如：标题居中、Times New Roman 24pt；正文双栏、10pt；参考文献采用 IEEE 格式……', 'Example: Center the title in 24pt Times New Roman; use two-column 10pt body text; apply IEEE references…')}
                        value={formatDescription}
                        onChange={(event) => setFormatDescription(event.target.value)}
                      />
                      <p className="mt-2 text-xs text-gray-500">{tr('输入内容后即可排版；若已选择文章，底部按钮会立即可用。', 'Once instructions are entered, the bottom formatting button becomes available if a document is selected.')}</p>
                    </div>
                  ) : (
                    <div>
                      <input
                        ref={formatFileInputRef}
                        type="file"
                        className="hidden"
                        accept=".txt,.docx,.zip,.tex,.tes,.cls,.pdf"
                        onChange={(event) => void handleFormatFileSelect(event)}
                      />
                      {selectedFormatFile ? (
                        <div className={`rounded-xl border p-4 ${isAnalyzingTemplate ? "border-purple-200 bg-purple-50" : recognizedTemplateRules ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
                          <div className="flex items-center gap-4">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm">
                              {isAnalyzingTemplate ? <Loader2 className="h-5 w-5 animate-spin text-purple-600" /> : <FileText className="h-5 w-5 text-blue-600" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-gray-900">{selectedFormatFile.name}</p>
                              <p className="mt-0.5 text-xs leading-5 text-gray-600">
                                {isAnalyzingTemplate ? tr("Qwen 正在识别页面、分栏、字体和段落样式…", "Qwen is analyzing pages, columns, fonts, and paragraph styles…") : templateAnalysisMessage || tr("模板已选择", "Template selected")}
                              </p>
                            </div>
                            <Button type="button" variant="outline" size="sm" className="shrink-0 bg-white" onClick={() => formatFileInputRef.current?.click()}>{tr('更换', 'Replace')}</Button>
                            <button
                              type="button"
                              className="rounded-md p-2 text-gray-400 hover:bg-white hover:text-red-500"
                              title={tr("取消使用该模板", "Stop using this template")}
                              onClick={() => {
                                setSelectedFormatFile(null)
                                setSelectedTemplate(null)
                                setRecognizedTemplateRules(undefined)
                                setTemplateAnalysisMessage("")
                                setShowRecognizedDetails(false)
                              }}
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          {recognizedTemplateRules && !isAnalyzingTemplate && (
                            <div className="mt-3 flex items-center justify-between border-t border-emerald-200/70 pt-3">
                              <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><Sparkles className="h-3.5 w-3.5" />{tr('格式已识别并保存', 'Format recognized and saved')}</span>
                              <button type="button" className="text-xs font-medium text-[#00796B]" onClick={() => setShowRecognizedDetails((shown) => !shown)}>
                                {showRecognizedDetails ? tr("收起识别结果", "Hide result") : tr("查看或修改识别结果", "Review or edit result")}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div
                          className="flex min-h-36 cursor-pointer items-center justify-center gap-4 rounded-xl border-2 border-dashed border-gray-300 bg-gradient-to-br from-blue-50/60 to-purple-50/50 p-6 text-center transition-colors hover:border-[#FF6F61]"
                          onClick={() => formatFileInputRef.current?.click()}
                        >
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
                            <Upload className="h-5 w-5 text-blue-600" />
                          </div>
                          <div className="text-left">
                            <p className="text-sm font-medium text-gray-800">{tr('选择格式模板文件', 'Choose a Format Template')}</p>
                            <p className="mt-1 text-xs leading-5 text-gray-500">{tr('支持 .docx、LaTeX .zip/.tex/.tes/.cls、.pdf；上传后自动识别并保存', 'Supports .docx, LaTeX .zip/.tex/.tes/.cls, and .pdf; analyzed and saved automatically')}</p>
                          </div>
                        </div>
                      )}
                      {showRecognizedDetails && recognizedTemplateRules && (
                        <textarea
                          aria-label={tr("模板识别结果", "Template analysis result")}
                          className="mt-3 h-44 w-full resize-y rounded-xl border border-gray-300 p-4 text-sm leading-6 focus:border-transparent focus:ring-2 focus:ring-[#00796B]"
                          value={formatDescription}
                          onChange={(event) => setFormatDescription(event.target.value)}
                        />
                      )}
                    </div>
                  )}
                </section>
              </CardContent>
            </Card>

          </div>
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 shadow-[0_-8px_30px_rgba(15,23,42,0.10)] backdrop-blur">
        <div className="container mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-medium text-gray-500">{tr('当前排版方案', 'Current Formatting Plan')}</p>
            <p className="truncate text-sm font-semibold text-gray-900">{activeFormatLabel}</p>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#00796B]"><Info className="h-3 w-3" />{tr('文档仅用于排版处理，“我的模板”保存在当前浏览器中', 'Documents are used only for formatting; My Templates are stored in this browser')}</p>
          </div>
          <Button
            size="lg"
            className="h-12 w-full shrink-0 rounded-xl bg-[#00796B] px-8 text-base text-white hover:bg-[#00695C] sm:w-auto"
            onClick={() => void handleSubmit()}
            disabled={!canStartFormatting}
          >
            {isAnalyzingTemplate ? tr("正在识别模板格式…", "Analyzing template…") : isProcessing ? tr("正在创建排版任务…", "Creating formatting job…") : !selectedFile ? tr("请先上传文章", "Upload a document first") : tr("开始智能排版", "Start Formatting")}
            {canStartFormatting && <ArrowRight className="ml-2 h-5 w-5" />}
          </Button>
        </div>
      </div>

      <footer className="mt-16 bg-gray-900 py-8 text-white">
        <div className="container mx-auto flex flex-col items-center justify-between gap-4 px-6 md:flex-row">
          <div className="flex items-center gap-2">
            <Image src="/logo.png" alt="StyleGPT Logo" width={30} height={30} className="rounded" />
            <span className="text-xl font-bold">Style<span className="text-[#FF6F61]">GPT</span></span>
          </div>
          <p className="text-sm text-gray-400">© 2026 StyleGPT. All rights reserved.</p>
        </div>
      </footer>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label={tr("模板预览", "Template preview")}>
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-900">{tr('模板预览', 'Template Preview')}</h3>
                <p className="mt-0.5 text-sm text-gray-500">{preview.template.name}</p>
              </div>
              <button type="button" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" onClick={() => setPreview(null)} aria-label={tr("关闭预览", "Close preview")}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto bg-gray-100 p-5 sm:p-8">
              {preview.kind === "system" && preview.template.id === "icee" ? (
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                    {tr('以下直接展示你提供的 ICCE 2026 Word 作者指南原文件渲染结果，共 4 页。', 'Preview rendered directly from your ICCE 2026 Word author guide (4 pages).')}
                  </div>
                  <iframe
                    title={tr("ICCE 2026 官方 Word 指南预览", "ICCE 2026 official Word guide preview")}
                    src="/api/template-preview/icee"
                    className="h-[70vh] w-full rounded-lg bg-white shadow-lg"
                  />
                </div>
              ) : preview.kind === "system" && preview.template.id === "iceel" ? (
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                    {tr('以下直接展示你提供的 ICEEL/ACM Word 原模板渲染结果，共 14 页。', 'Preview rendered directly from your ICEEL/ACM Word template (14 pages).')}
                  </div>
                  <iframe
                    title={tr("ICEEL 官方 Word 模板预览", "ICEEL official Word template preview")}
                    src="/api/template-preview/iceel"
                    className="h-[70vh] w-full rounded-lg bg-white shadow-lg"
                  />
                </div>
              ) : preview.kind === "system" && preview.template.id === "gccce-en" ? (
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                    {tr('以下直接展示你提供的 GCCCE 2026 English 官方 Word 模板渲染结果。', 'Preview rendered directly from your official GCCCE 2026 English Word template.')}
                  </div>
                  <iframe
                    title={tr("GCCCE 2026 English 官方 Word 模板预览", "GCCCE 2026 English official Word template preview")}
                    src="/api/template-preview/gccce/en"
                    className="h-[70vh] w-full rounded-lg bg-white shadow-lg"
                  />
                </div>
              ) : preview.kind === "system" ? (
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 sm:flex-row sm:items-center sm:justify-between">
                    <span>{tr('以下直接展示你提供的 IEEE Conference 2024 Word 原模板渲染结果，共 3 页。', 'Preview rendered directly from your IEEE Conference 2024 Word template (3 pages).')}</span>
                    <a
                      href="/templates/ieee-conference-a4.docx"
                      download="conference-template-a4.docx"
                      className="inline-flex shrink-0 items-center font-medium text-[#00796B] hover:underline"
                    >
                      <Download className="mr-1.5 h-4 w-4" />{tr('下载 Word 原模板', 'Download Original Word Template')}
                    </a>
                  </div>
                  <iframe
                    title={tr("IEEE Conference 2024 官方 Word 模板预览", "IEEE Conference 2024 official Word template preview")}
                    src="/templates/ieee-conference-a4.pdf"
                    className="h-[72vh] w-full rounded-lg bg-white shadow-lg"
                  />
                </div>
              ) : fileExtension(preview.template.file.name) === "pdf" ? (
                <iframe title={preview.template.name} src={URL.createObjectURL(preview.template.file)} className="h-[65vh] w-full rounded-lg bg-white" />
              ) : (
                <div className="mx-auto max-w-xl rounded-xl bg-white p-10 text-center shadow-sm">
                  <FileText className="mx-auto h-16 w-16 text-blue-500" />
                  <p className="mt-4 font-medium text-gray-800">{preview.template.name}</p>
                  <p className="mt-2 text-sm text-gray-500">{preview.template.file.name} · {(preview.template.file.size / 1024).toFixed(1)} KB</p>
                  <p className="mx-auto mt-5 max-w-md text-sm leading-6 text-gray-500">{tr('Word 与 LaTeX 文件会作为真实排版模板使用。浏览器暂不支持完整还原其页面样式，可下载后在对应编辑器中查看。', 'Word and LaTeX files are used as real formatting templates. Download the file to inspect its full layout in the corresponding editor.')}</p>
                </div>
              )}
            </div>

            {preview.kind === "mine" && (
              <div className="flex justify-end border-t bg-white px-5 py-3">
                <Button
                  type="button"
                  className="bg-[#00796B] text-white hover:bg-[#00695C]"
                  onClick={() => {
                    const url = URL.createObjectURL(preview.template.file)
                    const anchor = document.createElement("a")
                    anchor.href = url
                    anchor.download = preview.template.file.name
                    anchor.click()
                    URL.revokeObjectURL(url)
                  }}
                >
                  <Download className="mr-2 h-4 w-4" />{tr('下载查看', 'Download to View')}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {templateToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="delete-template-title">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label={tr("取消删除", "Cancel deletion")}
            onClick={() => setTemplateToDelete(null)}
          />
          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-gray-200 p-6">
              <h3 id="delete-template-title" className="text-lg font-semibold text-gray-900">{tr('确认删除', 'Confirm Deletion')}</h3>
              <button type="button" className="rounded-full p-1 transition-colors hover:bg-gray-100" onClick={() => setTemplateToDelete(null)} aria-label={tr("关闭", "Close")}>
                <X className="h-5 w-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
                <AlertTriangle className="h-6 w-6 text-red-600" />
              </div>
              <h4 className="text-lg font-medium text-gray-900">{tr(`确定删除模板“${templateToDelete.name}”吗？`, `Delete template “${templateToDelete.name}”?`)}</h4>
              <p className="mt-2 text-sm text-gray-600">{tr('删除后无法恢复，请谨慎操作。', 'This action cannot be undone.')}</p>
              <div className="mt-6 flex justify-center gap-3">
                <button type="button" className="rounded-lg border border-gray-300 px-6 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100" onClick={() => setTemplateToDelete(null)}>
                  {tr('取消', 'Cancel')}
                </button>
                <button type="button" className="rounded-lg bg-red-600 px-6 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700" onClick={() => void removeTemplate()}>
                  {tr('确认删除', 'Delete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function UploadPage() {
  return <UploadContent />
}
