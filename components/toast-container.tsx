"use client"

import { Toast } from "@/components/ui/toast"
import { useToast } from "@/lib/toast"
import { useMemo } from "react"

export function ToastContainer() {
  const { toasts, removeToast } = useToast()

  // 只在客户端渲染
  if (typeof window === 'undefined') return null

  if (toasts.length === 0) return null

  return (
    <div className="fixed top-4 right-4 z-50 space-y-2">
      {toasts.map((toast, index) => (
        <Toast
          key={`${toast.id}_${index}`} // 添加索引确保唯一性
          message={toast.message}
          type={toast.type}
          duration={toast.duration}
          onClose={() => removeToast(toast.id)}
        />
      ))}
    </div>
  )
}