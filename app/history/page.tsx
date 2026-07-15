"use client"

import { useState, useEffect } from "react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { 
  ArrowLeft, 
  Clock, 
  FileText, 
  Download, 
  Eye, 
  Search, 
  Filter, 
  Calendar,
  CheckCircle,
  RefreshCw,
  AlertCircle
} from "lucide-react"
import Link from "next/link"

import { Navbar } from "@/components/navbar"
import { Dialog } from "@/components/dialog"
import { useAuth } from "@/lib/auth-utils"
import { HistoryRecord } from "@/lib/user-database"
import { getCurrentUserHistory, removeHistoryRecord } from "@/lib/history-service"
import { getGeneratedDocument } from "@/lib/generated-document-storage"
import { useToast } from "@/lib/toast"
import { useLanguage } from "@/lib/language-context"

const HISTORY_PAGE_SIZE = 10

function getHistorySummary(item: HistoryRecord, english = false) {
  const description = (item.description || "").trim()
  if (!description) return english ? (item.status === 'completed' ? 'Document formatting completed' : 'No description') : (item.status === "completed" ? "文档排版已完成" : "暂无说明")

  if (/系统从 Word XML|确定性测量值|AI 分析|页面设置[\s\S]*页边距/i.test(description)) {
    return english ? 'Formatted with the uploaded Word template' : "已按上传的 Word 模板完成排版"
  }
  if (/IEEE Conference/i.test(description)) return english ? 'IEEE Conference 2024 template applied' : "已套用 IEEE Conference 2024 模板"
  if (/ICEE|ICCE 2026/i.test(description)) return english ? 'ICEE / ICCE 2026 template applied' : "已套用 ICEE / ICCE 2026 模板"
  if (/ICEEL|ACM Word/i.test(description)) return english ? 'ICEEL template applied' : "已套用 ICEEL 模板"
  if (/GCCCE/i.test(description)) return english ? 'GCCCE 2026 English template applied' : "已套用 GCCCE 2026 English 模板"

  const plainText = description
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return plainText.length > 72 ? `${plainText.slice(0, 72)}…` : plainText
}

function localizeRecordValue(value: string, english: boolean) {
  if (!english) return value
  return value
    .replace(/^Word 文档$/i, 'Word document')
    .replace(/^模板套用$/i, 'Template formatting')
    .replace(/^智能排版$/i, 'Smart formatting')
    .replace(/^期刊模板$/i, 'Journal template')
    .replace(/(\d+)秒$/i, '$1 sec')
}

function HistoryContent() {
  const { user, isLoading } = useAuth()
  const { showToast } = useToast()
  const { language, tr } = useLanguage()
  const canViewHistory = true
  const [searchQuery, setSearchQuery] = useState("")
  const [filterStatus, setFilterStatus] = useState("all")
  const [currentPage, setCurrentPage] = useState(1)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogTitle, setDialogTitle] = useState("")
  const [dialogContent, setDialogContent] = useState("")
  const [currentAction, setCurrentAction] = useState<"preview" | "download" | "delete" | null>(null)
  const [currentItem, setCurrentItem] = useState<HistoryRecord | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [itemToDelete, setItemToDelete] = useState<string | null>(null)
  
  const [historyItems, setHistoryItems] = useState<HistoryRecord[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(true)
  
  // 加载用户历史记录
  useEffect(() => {
    if (!isLoading) {
      loadUserHistory()
    }
  }, [user, isLoading])
  
  const loadUserHistory = () => {
    setIsLoadingHistory(true)
    try {
      // 从数据库获取真实的历史记录
      const userHistory = getCurrentUserHistory()
      setHistoryItems(userHistory)
    } catch (error) {
      console.error("加载历史记录失败:", error)
      setHistoryItems([])
    } finally {
      setIsLoadingHistory(false)
    }
  }
  
  // 删除历史记录项 - 打开确认弹窗
  const handleDelete = (id: string) => {
    setItemToDelete(id)
    setDeleteDialogOpen(true)
  }
  
  // 确认删除
  const confirmDelete = () => {
    if (itemToDelete) {
      // 从数据库删除记录
      const success = removeHistoryRecord(itemToDelete)
      if (success) {
        // 更新本地状态
        setHistoryItems(prev => prev.filter(item => item.id !== itemToDelete))
      }
      setDeleteDialogOpen(false)
      setItemToDelete(null)
    }
  }
  
  // 取消删除
  const cancelDelete = () => {
    setDeleteDialogOpen(false)
    setItemToDelete(null)
  }
  
  // 下载文档
  const handleDownload = async (item: HistoryRecord) => {
    try {
      const documentId = item.documentId || item.id
      const document = await getGeneratedDocument(documentId)
      if (!document) throw new Error('文档文件已过期或已被清理')
      const url = URL.createObjectURL(document.blob)
      const anchor = window.document.createElement('a')
      anchor.href = url
      anchor.download = item.fileName || document.fileName
      window.document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      showToast('文档下载已开始', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : '下载失败', 'error')
    }
  }
  
  // 预览文档
  const handlePreview = (item: HistoryRecord) => {
    const documentId = item.documentId || item.id
    localStorage.setItem('currentProcessId', documentId)
    localStorage.setItem('processingResult', JSON.stringify({
      processId: documentId,
      generatedDocumentId: documentId,
      fileName: item.title,
      formattedFile: item.fileName,
      completedAt: item.completedAt,
    }))
    window.location.href = `/preview?processId=${documentId}`
  }
  
  // 确认操作
  const handleConfirm = () => {
    if (currentAction === "download" && currentItem) {
      // 模拟下载
      console.log(`开始下载文档：${currentItem.title}`)
      // 实际应该调用下载API
    }
    if (currentAction === "preview" && currentItem) {
      // 模拟预览
      console.log(`预览文档：${currentItem.title}`)
      // 实际应该跳转到预览页面
    }
    setDialogOpen(false)
    setCurrentAction(null)
    setCurrentItem(null)
  }
  
  const filteredItems = historyItems.filter(item => {
    if (searchQuery && !item.title.toLowerCase().includes(searchQuery.toLowerCase()) && 
        !item.description.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false
    }
    if (filterStatus !== "all" && item.status !== filterStatus) {
      return false
    }
    return true
  })
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / HISTORY_PAGE_SIZE))
  const activePage = Math.min(currentPage, totalPages)
  const pageStart = (activePage - 1) * HISTORY_PAGE_SIZE
  const paginatedItems = filteredItems.slice(pageStart, pageStart + HISTORY_PAGE_SIZE)
  const firstVisiblePage = Math.max(1, Math.min(activePage - 2, totalPages - 4))
  const visiblePages = Array.from(
    { length: Math.min(5, totalPages) },
    (_, index) => firstVisiblePage + index,
  )
  
  const getStatusBadge = (status: string) => {
    switch(status) {
      case "completed":
        return <Badge className="bg-[#4DB6AC] hover:bg-[#4DB6AC]/90"><CheckCircle className="h-3 w-3 mr-1" /> {tr('已完成', 'Completed')}</Badge>
      case "processing":
        return <Badge className="bg-[#F1C40F] hover:bg-[#F1C40F]/90"><RefreshCw className="h-3 w-3 mr-1 animate-spin" /> {tr('处理中', 'Processing')}</Badge>
      case "failed":
        return <Badge className="bg-[#FF6F61] hover:bg-[#FF6F61]/90"><AlertCircle className="h-3 w-3 mr-1" /> {tr('失败', 'Failed')}</Badge>
      default:
        return null
    }
  }
  
  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-gray-50">
      {/* Navigation */}
      <Navbar />

      {/* Main Content */}
      <div className="container mx-auto px-6 py-12">
        <div className="max-w-7xl mx-auto">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-900 mb-2">{tr('文档处理历史记录', 'Document History')}</h1>
            <p className="text-gray-600">{tr('查看您所有的文档排版任务', 'Review all your document formatting jobs')}</p>
          </div>
          
          {isLoading || isLoadingHistory ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-[#FF6F61]"></div>
              <p className="mt-4 text-gray-600">{tr('加载中...', 'Loading...')}</p>
            </div>
          ) : !canViewHistory ? (
            <Card className="border-0 shadow-lg">
              <CardContent className="p-12 text-center">
                <div className="w-20 h-20 mx-auto mb-6 bg-gray-100 rounded-full flex items-center justify-center">
                  <FileText className="h-10 w-10 text-gray-400" />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-2">{tr('请先登录', 'Sign in first')}</h3>
                <p className="text-gray-600 mb-6">{tr('登录后才能查看您的文档处理历史记录', 'Sign in to view your document history')}</p>
                <Link href="/login">
                  <Button className="bg-[#FF6F61] hover:bg-[#FF6F61]/90">
                    {tr('立即登录', 'Sign In')}
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Stats Summary - 动态计算 */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
                <Card className="border-0 shadow-sm">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-500">{tr('总任务数', 'Total Jobs')}</p>
                      <p className="text-2xl font-bold text-gray-900">{historyItems.length}</p>
                    </div>
                    <FileText className="h-8 w-8 text-blue-500" />
                  </CardContent>
                </Card>
                <Card className="border-0 shadow-sm">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-500">{tr('已完成', 'Completed')}</p>
                      <p className="text-2xl font-bold text-[#4DB6AC]">
                        {historyItems.filter(item => item.status === "completed").length}
                      </p>
                    </div>
                    <CheckCircle className="h-8 w-8 text-[#4DB6AC]" />
                  </CardContent>
                </Card>
                <Card className="border-0 shadow-sm">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-500">{tr('处理中', 'Processing')}</p>
                      <p className="text-2xl font-bold text-[#F1C40F]">
                        {historyItems.filter(item => item.status === "processing").length}
                      </p>
                    </div>
                    <RefreshCw className="h-8 w-8 text-[#F1C40F] animate-spin" />
                  </CardContent>
                </Card>
                <Card className="border-0 shadow-sm">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-500">{tr('失败', 'Failed')}</p>
                      <p className="text-2xl font-bold text-[#FF6F61]">
                        {historyItems.filter(item => item.status === "failed").length}
                      </p>
                    </div>
                    <AlertCircle className="h-8 w-8 text-[#FF6F61]" />
                  </CardContent>
                </Card>
              </div>
          
          {/* Search and Filter */}
          <Card className="border-0 shadow-lg mb-8">
            <CardContent className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="relative">
                  <Search className="absolute left-3 top-3 h-5 w-5 text-gray-400" />
                  <Input
                    placeholder={tr('搜索历史记录...', 'Search history...')}
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value)
                      setCurrentPage(1)
                    }}
                    className="pl-10"
                  />
                </div>
                <div className="flex items-center space-x-2">
                  <Filter className="h-5 w-5 text-gray-400" />
                  <select 
                    className="w-full p-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={filterStatus}
                    onChange={(e) => {
                      setFilterStatus(e.target.value)
                      setCurrentPage(1)
                    }}
                  >
                    <option value="all">{tr('所有状态', 'All statuses')}</option>
                    <option value="completed">{tr('已完成', 'Completed')}</option>
                    <option value="processing">{tr('处理中', 'Processing')}</option>
                    <option value="failed">{tr('失败', 'Failed')}</option>
                  </select>
                </div>
                <div className="flex items-center space-x-2">
                  <Calendar className="h-5 w-5 text-gray-400" />
                  <select className="w-full p-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <option value="all">{tr('所有时间', 'All time')}</option>
                    <option value="today">{tr('今天', 'Today')}</option>
                    <option value="week">{tr('本周', 'This week')}</option>
                    <option value="month">{tr('本月', 'This month')}</option>
                  </select>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* History List */}
          <div className="space-y-4">
            {paginatedItems.map((item) => (
              <Card key={item.id} className="border-0 shadow-lg hover:bg-gray-50 hover:shadow-xl transition-all duration-300">
                <CardContent className="p-6">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    {/* Left Content */}
                    <div className="flex-1">
                      <div className="flex items-start gap-4">
                        <div className="text-2xl">{item.icon}</div>
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <h3 className="text-lg font-semibold text-gray-900">{item.title}</h3>
                            {getStatusBadge(item.status)}
                          </div>
                          <p className="mb-2 line-clamp-1 text-sm text-gray-600" title={getHistorySummary(item, language === 'en')}>
                            {getHistorySummary(item, language === 'en')}
                          </p>
                          <div className="flex flex-wrap gap-3 text-sm text-gray-500">
                            <span className="flex items-center">
                              <Calendar className="h-3 w-3 mr-1" />
                              {new Date(item.createdAt).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN')}
                            </span>
                            <span className="flex items-center">
                              <FileText className="h-3 w-3 mr-1" />
                              {localizeRecordValue(item.fileType, language === 'en')}
                            </span>
                            <span className="flex items-center">
                              <Clock className="h-3 w-3 mr-1" />
                              {localizeRecordValue(item.duration, language === 'en')}
                            </span>
                            <span className="px-2 py-1 bg-gray-100 rounded text-xs">
                              {localizeRecordValue(item.format, language === 'en')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    
                    {/* Right Actions */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      {item.status === "completed" && item.canDownload && (
                        <>
                          <Button 
                            size="sm" 
                            className="bg-[#FF6F61] hover:bg-[#FF6F61]/90"
                            onClick={() => handlePreview(item)}
                          >
                            <Eye className="h-4 w-4 mr-1" />
                            {tr('预览', 'Preview')}
                          </Button>
                          <Button 
                            size="sm" 
                            variant="outline"
                            className="border-[#FF6F61] text-[#FF6F61] hover:bg-[#FF6F61] hover:text-white"
                            onClick={() => handleDownload(item)}
                          >
                            <Download className="h-4 w-4 mr-1" />
                            {tr('下载', 'Download')}
                          </Button>
                        </>
                      )}
                      {item.status === "processing" && (
                        <Button size="sm" className="bg-[#F1C40F] hover:bg-[#F1C40F]/90">
                          <RefreshCw className="h-4 w-4 mr-1 animate-spin" />
                          {tr('处理中', 'Processing')}
                        </Button>
                      )}
                      {item.status === "failed" && (
                        <Button size="sm" className="bg-[#FF6F61] hover:bg-[#FF6F61]/90">
                          <AlertCircle className="h-4 w-4 mr-1" />
                          {tr('失败', 'Failed')}
                        </Button>
                      )}
                      
                      {/* 删除按钮 */}
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="text-red-600 hover:text-red-800 hover:bg-red-100 border-red-300 bg-red-50 transition-colors"
                        onClick={() => handleDelete(item.id)}
                      >
                        {tr('删除', 'Delete')}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
            
            {filteredItems.length === 0 && historyItems.length === 0 ? (
              <Card className="border-0 shadow-lg">
                <CardContent className="p-12 text-center">
                  <FileText className="h-12 w-12 text-gray-300 mx-auto mb-4" />
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">{tr('暂无历史记录', 'No history yet')}</h3>
                  <p className="text-gray-600 mb-6">{tr('您还没有进行过文档排版处理，开始您的第一个任务吧！', 'You have not formatted any documents yet. Start your first job.')}</p>
                  <Link href="/upload">
                    <Button className="bg-[#FF6F61] hover:bg-[#FF6F61]/90">
                      {tr('开始新的排版任务', 'Start a New Job')}
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            ) : filteredItems.length === 0 && historyItems.length > 0 ? (
              <Card className="border-0 shadow-lg">
                <CardContent className="p-12 text-center">
                  <FileText className="h-12 w-12 text-gray-300 mx-auto mb-4" />
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">{tr('未找到匹配的历史记录', 'No matching records')}</h3>
                  <p className="text-gray-600 mb-6">{tr('尝试调整搜索或筛选条件', 'Try changing the search or filters')}</p>
                  <Button 
                    className="bg-[#FF6F61] hover:bg-[#FF6F61]/90"
                    onClick={() => {
                      setSearchQuery("")
                      setFilterStatus("all")
                      setCurrentPage(1)
                    }}
                  >
                    {tr('重置筛选条件', 'Reset Filters')}
                  </Button>
                </CardContent>
              </Card>
            ) : null}
          </div>
          
          {/* Pagination */}
          {filteredItems.length > 0 && (
            <div className="mt-8 flex justify-between items-center">
              <div className="text-sm text-gray-500">
                {tr('显示', 'Showing')} {pageStart + 1}-{Math.min(pageStart + HISTORY_PAGE_SIZE, filteredItems.length)}，{tr('共', 'of')} {filteredItems.length} {tr('条记录', 'records')}
              </div>
              <div className="flex space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePage === 1}
                  onClick={() => setCurrentPage(activePage - 1)}
                >
                  {tr('上一页', 'Previous')}
                </Button>
                {visiblePages.map(page => (
                  <Button
                    key={page}
                    variant="outline"
                    size="sm"
                    className={page === activePage ? "bg-blue-50 border-blue-200 text-blue-600" : ""}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </Button>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePage === totalPages}
                  onClick={() => setCurrentPage(activePage + 1)}
                >
                  {tr('下一页', 'Next')}
                </Button>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>
      
      {/* Footer */}
      <footer className="bg-gray-900 text-white py-8 mt-16">
        <div className="container mx-auto px-6">
          <div className="flex flex-col md:flex-row justify-between items-center">
            <div className="flex items-center space-x-2 mb-4 md:mb-0">
              <Image src="/logo.png" alt="StyleGPT Logo" width={30} height={30} className="rounded" />
              <span className="text-xl font-bold">Style<span className="text-[#FF6F61]">GPT</span></span>
            </div>
            <div className="text-gray-400 text-sm">
              © 2026 StyleGPT. {tr('保留所有权利。历史记录保存90天', 'All rights reserved. History is retained for 90 days.')}
            </div>
          </div>
        </div>
      </footer>

      {/* 自定义弹窗 */}
      <Dialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onConfirm={handleConfirm}
        title={dialogTitle}
      >
        <div className="whitespace-pre-line text-gray-700">
          {dialogContent}
        </div>
      </Dialog>

      {/* 删除确认弹窗 */}
      {deleteDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* 背景遮罩 */}
          <div 
            className="absolute inset-0 bg-black/50"
            onClick={cancelDelete}
          />
          
          {/* 确认对话框 */}
          <div className="relative z-10 w-full max-w-md mx-4 bg-white rounded-xl shadow-lg animate-in fade-in zoom-in-95 duration-200">
            {/* 标题栏 */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">{tr('确认删除', 'Confirm Deletion')}</h3>
              <button
                onClick={cancelDelete}
                className="p-1 rounded-full hover:bg-gray-100 transition-colors"
              >
                <svg className="h-5 w-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            {/* 内容 */}
            <div className="p-6">
              <div className="flex items-center justify-center mb-4">
                <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center">
                  <svg className="h-6 w-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.732-.833-2.502 0L4.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
                  </svg>
                </div>
              </div>
              
              <h4 className="text-center text-lg font-medium text-gray-900 mb-2">
                {tr('确定要删除这条历史记录吗？', 'Delete this history record?')}
              </h4>
              
              <p className="text-center text-gray-600 mb-6">
                {tr('删除后无法恢复，请谨慎操作。', 'This action cannot be undone.')}
              </p>
              
              {/* 底部按钮 */}
              <div className="flex justify-center gap-3">
                <button
                  onClick={cancelDelete}
                  className="px-6 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition-colors border border-gray-300"
                >
                  {tr('取消', 'Cancel')}
                </button>
                <button
                  onClick={confirmDelete}
                  className="px-6 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
                >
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

export default function HistoryPage() {
  return <HistoryContent />
}
