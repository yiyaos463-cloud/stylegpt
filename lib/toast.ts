"use client"

import React, { createContext, useContext, useState, useCallback, ReactNode } from "react"

type ToastType = "success" | "error" | "info" | "warning"

interface ToastItem {
  id: string
  message: string
  type: ToastType
  duration?: number
}

interface ToastContextType {
  toasts: ToastItem[]
  showToast: (message: string, type?: ToastType, duration?: number) => void
  removeToast: (id: string) => void
}

const ToastContext = createContext<ToastContextType | undefined>(undefined)

interface ToastProviderProps {
  children: ReactNode
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const showToast = useCallback((message: string, type: ToastType = "info", duration?: number) => {
    // 使用时间戳+随机数确保唯一ID
    const id = `toast_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    
    setToasts(prev => [...prev, { id, message, type, duration }])
    
    // 自动移除
    if (duration && duration > 0) {
      setTimeout(() => {
        setToasts(prev => prev.filter(toast => toast.id !== id))
      }, duration)
    }
  }, [])

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id))
  }, [])

  const value: ToastContextType = {
    toasts,
    showToast,
    removeToast
  }

  return React.createElement(
    ToastContext.Provider,
    { value: value },
    children
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider")
  }
  return context
}