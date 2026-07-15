"use client"

import { Globe } from "lucide-react"
import { useLanguage } from "@/lib/language-context"

export function LanguageSwitcher() {
  const { language, setLanguage } = useLanguage()
  
  const toggleLanguage = () => {
    setLanguage(language === 'zh' ? 'en' : 'zh')
  }
  
  return (
    <button
      onClick={toggleLanguage}
      className="flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-300 hover:border-gray-400 transition-colors text-sm font-medium"
      aria-label={language === 'zh' ? 'Switch to English' : '切换到中文'}
    >
      <Globe className="h-4 w-4 text-gray-600" />
      <span className="text-gray-700">{language === 'zh' ? 'EN' : '中文'}</span>
    </button>
  )
}