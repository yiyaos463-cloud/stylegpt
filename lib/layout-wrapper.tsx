"use client"

import { LanguageProvider } from "./language-context"
import { ToastProvider } from "./toast"
import { ToastContainer } from "@/components/toast-container"

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      <ToastProvider>
        {children}
        <ToastContainer />
      </ToastProvider>
    </LanguageProvider>
  )
}