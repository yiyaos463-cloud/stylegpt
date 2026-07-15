"use client"

import { ReactNode } from "react"
import { X } from "lucide-react"
import { useLanguage } from "@/lib/language-context"

interface DialogProps {
  isOpen: boolean
  onClose: () => void
  onConfirm?: () => void
  title: string
  children: ReactNode
}

export function Dialog({ isOpen, onClose, onConfirm, title, children }: DialogProps) {
  const { tr } = useLanguage()
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* 背景遮罩 */}
      <div 
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
      />
      
      {/* 对话框 */}
      <div className="relative z-10 w-full max-w-md mx-4 bg-white rounded-xl shadow-lg">
        {/* 标题栏 */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-gray-100 transition-colors"
          >
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>
        
        {/* 内容 */}
        <div className="p-6">
          {children}
        </div>
        
        {/* 底部按钮 */}
        <div className="flex justify-end gap-3 p-6 border-t border-gray-200">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            {tr('取消', 'Cancel')}
          </button>
          {onConfirm ? (
            <button
              onClick={onConfirm}
              className="px-4 py-2 text-sm font-medium text-white bg-[#FF6F61] hover:bg-[#FF6F61]/90 rounded-lg transition-colors"
            >
              {tr('确认', 'Confirm')}
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-white bg-[#FF6F61] hover:bg-[#FF6F61]/90 rounded-lg transition-colors"
            >
              {tr('关闭', 'Close')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
