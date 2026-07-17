"use client"

import { useEffect, useRef, useState } from "react"
import { FileText, Loader2, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLanguage } from "@/lib/language-context"

interface BrowserDocxPreviewProps {
  blob: Blob
}

export function BrowserDocxPreview({ blob }: BrowserDocxPreviewProps) {
  const { tr } = useLanguage()
  const bodyRef = useRef<HTMLDivElement>(null)
  const styleRef = useRef<HTMLDivElement>(null)
  const [renderKey, setRenderKey] = useState(0)
  const [isRendering, setIsRendering] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    const render = async () => {
      const body = bodyRef.current
      const styles = styleRef.current
      if (!body || !styles) return
      body.replaceChildren()
      styles.replaceChildren()
      setIsRendering(true)
      setError('')

      try {
        const { renderAsync } = await import('docx-preview')
        await renderAsync(blob, body, styles, {
          inWrapper: true,
          hideWrapperOnPrint: false,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          renderAltChunks: true,
          ignoreLastRenderedPageBreak: false,
          useBase64URL: true,
          experimental: true,
          debug: false,
        })
      } catch (renderError) {
        console.error('浏览器 DOCX 预览失败:', renderError)
        if (!cancelled) {
          setError(renderError instanceof Error ? renderError.message : tr('浏览器无法渲染此文档', 'The browser could not render this document'))
        }
      } finally {
        if (!cancelled) setIsRendering(false)
      }
    }

    void render()
    return () => {
      cancelled = true
      bodyRef.current?.replaceChildren()
      styleRef.current?.replaceChildren()
    }
  }, [blob, renderKey, tr])

  return (
    <div className="browser-docx-preview mx-auto min-h-[720px] w-full max-w-[1000px] overflow-auto rounded-lg bg-[#d9dde1]">
      <div ref={styleRef} className="hidden" aria-hidden="true" />
      {isRendering && (
        <div className="flex min-h-[720px] flex-col items-center justify-center text-gray-600">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#00796B]" />
          <span>{tr('正在浏览器中渲染最终 Word 文档…', 'Rendering the final Word document in your browser…')}</span>
        </div>
      )}
      {error && !isRendering && (
        <div className="flex min-h-[720px] flex-col items-center justify-center px-6 text-center text-gray-700">
          <FileText className="mb-4 h-10 w-10 text-gray-400" />
          <p className="font-medium">{tr('此文档暂时无法在浏览器中预览', 'This document cannot currently be previewed in the browser')}</p>
          <p className="mt-2 max-w-lg text-sm text-gray-500">{error}</p>
          <Button type="button" variant="outline" className="mt-5 bg-white" onClick={() => setRenderKey(value => value + 1)}>
            <RotateCcw className="mr-2 h-4 w-4" />{tr('重新渲染', 'Render Again')}
          </Button>
        </div>
      )}
      <div ref={bodyRef} className={isRendering || error ? 'hidden' : 'block'} />
      <style>{`
        .browser-docx-preview .docx-wrapper {
          min-height: 720px;
          padding: 28px 16px 40px;
          background: transparent;
          align-items: center;
        }
        .browser-docx-preview .docx-wrapper > section.docx {
          margin: 0 auto 24px;
          box-shadow: 0 3px 14px rgba(15, 23, 42, .15);
        }
        @media (max-width: 840px) {
          .browser-docx-preview .docx-wrapper {
            align-items: flex-start;
          }
        }
      `}</style>
    </div>
  )
}
