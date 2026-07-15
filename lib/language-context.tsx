"use client"

import { createContext, useContext, useEffect, useState, ReactNode } from 'react'

type Language = 'zh' | 'en'

interface LanguageContextType {
  language: Language
  setLanguage: (lang: Language) => void
  t: (key: string) => string
  tr: (zh: string, en: string) => string
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined)

// 翻译字典
const translations = {
  zh: {
    // 导航
    'home': '首页',
    'upload': '上传',
    'history': '历史记录',
    'login': '登录',
    'myAccount': '我的账户',
    'startUsing': '开始使用',
    'immediateExperience': '立即体验',
    'learnMore': '了解更多',
    
    // 首页
    'heroTitle': '让每一篇论文，精准抵达格式标准',
    'heroSubtitle': '从自然语言要求到规范 Word：AI 理解内容，Loop Engineering 持续识别、验证与修正',
    'privacyPromise': '您的文档仅用于排版处理，不会上传至任何查重或AI检测数据库',
    'features': '核心功能',
    'howItWorks': '工作原理',
    
    // 功能卡片
    'smartUpload': '智能上传与解析',
    'smartUploadDesc': '上传文档并描述格式要求',
    'loopEngineering': 'Loop Engineering',
    'loopEngineeringDesc': '生成、实测、修正，再验证',
    'previewExport': '预览与导出',
    'previewExportDesc': '所见即所得编辑体验',
    
    // 上传页面
    'uploadYourDocument': '上传您的文档',
    'formatRequirements': '格式要求',
    'templateSelection': '模板选择',
    'languageSupport': '多语言支持',
    'emailVerification': '邮箱验证（可选）',
    'startSmartTypesetting': '开始智能排版',
    'estimatedTime': '预计处理时间',
    
    // 处理页面
    'smartTypesetting': '智能排版处理中',
    'iteration': '迭代',
    'realTimeLogs': '实时处理日志',
    'agentStatus': 'Agent状态',
    'executingAgent': '执行Agent',
    'reviewAgent': '审查Agent',
    'goToPreview': '完成后前往预览',
  },
  en: {
    // Navigation
    'home': 'Home',
    'upload': 'Upload',
    'history': 'History',
    'login': 'Login',
    'myAccount': 'My Account',
    'startUsing': 'Start Using',
    'immediateExperience': 'Try Now',
    'learnMore': 'Learn More',
    
    // Home page
    'heroTitle': 'Every Paper, Precisely Aligned with the Standard',
    'heroSubtitle': 'From natural-language requirements to a compliant Word document—AI understands, Loop Engineering validates and corrects',
    'privacyPromise': 'Your documents are only used for formatting processing and will not be uploaded to any plagiarism or AI detection databases',
    'features': 'Core Features',
    'howItWorks': 'How It Works',
    
    // Feature cards
    'smartUpload': 'Smart Upload & Analysis',
    'smartUploadDesc': 'Upload documents and describe formatting requirements',
    'loopEngineering': 'Loop Engineering',
    'loopEngineeringDesc': 'Generate, inspect, correct, and validate again',
    'previewExport': 'Preview & Export',
    'previewExportDesc': 'WYSIWYG editing experience',
    
    // Upload page
    'uploadYourDocument': 'Upload Your Document',
    'formatRequirements': 'Format Requirements Description',
    'templateSelection': 'Template Selection',
    'languageSupport': 'Multi-language Support',
    'emailVerification': 'Email Verification (Optional)',
    'startSmartTypesetting': 'Start Smart Typesetting',
    'estimatedTime': 'Estimated Processing Time',
    
    // Processing page
    'smartTypesetting': 'Smart Typesetting Processing',
    'iteration': 'Iteration',
    'realTimeLogs': 'Real-time Processing Logs',
    'agentStatus': 'Agent Status',
    'executingAgent': 'Executing Agent',
    'reviewAgent': 'Review Agent',
    'goToPreview': 'Go to Preview After Completion',
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>('zh')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const saved = window.localStorage.getItem('stylegpt-language')
    const initial = saved === 'zh' || saved === 'en' ? saved : 'zh'
    setLanguage(initial)
    document.documentElement.lang = initial === 'zh' ? 'zh-CN' : 'en'
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready) return
    window.localStorage.setItem('stylegpt-language', language)
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  }, [language, ready])
  
  const t = (key: string): string => {
    return translations[language][key as keyof typeof translations[typeof language]] || key
  }
  const tr = (zh: string, en: string) => language === 'zh' ? zh : en
  
  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, tr }}>
      {ready ? children : <div className="min-h-screen bg-white" aria-hidden="true" />}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const context = useContext(LanguageContext)
  if (context === undefined) {
    throw new Error('useLanguage must be used within a LanguageProvider')
  }
  return context
}
