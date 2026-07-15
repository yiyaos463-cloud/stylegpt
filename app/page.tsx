"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Navbar } from "@/components/navbar"
import { useLanguage } from "@/lib/language-context"
import { Upload, Eye, Shield, ShieldCheck, Sparkles, Zap, Users, Globe, RefreshCw, Clock3, FileWarning, Layers3 } from "lucide-react"
import Link from "next/link"

function HomeContent() {
  const [animatedText, setAnimatedText] = useState("")
  const { t, tr } = useLanguage()
  const fullText = t('heroTitle')

  useEffect(() => {
    // Only run animation on client side to avoid hydration issues
    if (typeof window !== 'undefined') {
      let i = 0
      const typingInterval = setInterval(() => {
        if (i <= fullText.length) {
          setAnimatedText(fullText.substring(0, i))
          i++
        } else {
          clearInterval(typingInterval)
        }
      }, 100)

      return () => clearInterval(typingInterval)
    }
  }, [fullText])

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-[#FF6F61]/10 animate-fade-in">
      {/* Navigation */}
      <Navbar />

      {/* Hero Section with Animations */}
      <section className="container mx-auto px-6 py-16 md:py-24 text-center relative overflow-hidden">
        {/* Background Animation */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-40 -right-40 w-80 h-80 bg-[#FF6F61]/10 rounded-full blur-3xl animate-float"></div>
          <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-[#4DB6AC]/10 rounded-full blur-3xl animate-float" style={{ animationDelay: '1.5s' }}></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#F1C40F]/5 rounded-full blur-3xl"></div>
        </div>

        {/* Animated Badges */}
        <div className="flex flex-wrap justify-center gap-3 mb-8">
          <span className="px-4 py-2 bg-[#FF6F61]/10 text-[#FF6F61] rounded-full text-sm font-medium animate-pulse-glow">
            <Sparkles className="inline mr-2 h-4 w-4" />
            {tr('AI驱动', 'AI Powered')}
          </span>
          <span className="px-4 py-2 bg-[#4DB6AC]/10 text-[#00796B] rounded-full text-sm font-medium">
            <Zap className="inline mr-2 h-4 w-4" />
            {tr('快速排版', 'Fast Formatting')}
          </span>
          <span className="px-4 py-2 bg-blue-100 text-blue-600 rounded-full text-sm font-medium">
            <Globe className="inline mr-2 h-4 w-4" />
            {tr('多语言支持', 'Bilingual Interface')}
          </span>
        </div>

        {/* Animated Main Title */}
        <h1 className="heading-1 mb-6 relative">
          <span className="block text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight">
            {animatedText}
            <span className="animate-blink text-[#FF6F61] ml-1">|</span>
          </span>
        </h1>

        {/* Animated Subtitle */}
        <p className="paragraph-large mb-10 max-w-3xl mx-auto text-2xl font-medium text-gradient">
          {t('heroSubtitle')}
        </p>

        {/* Animated CTA Buttons */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center animate-fade-in" style={{ animationDelay: '2s' }}>
          <Link href="/upload">
            <Button size="lg" className="bg-[#FF6F61] hover:bg-[#FF6F61]/90 px-8 rounded-xl shadow-lg transform hover:scale-105 transition-all duration-300">
              <Upload className="mr-2 h-5 w-5" />
              {t('immediateExperience')}
              <Sparkles className="ml-2 h-4 w-4" />
            </Button>
          </Link>
          <Link href="#features">
            <Button size="lg" variant="outline" className="rounded-xl border-blue-300 text-blue-600 hover:bg-blue-50 hover:text-blue-700 transform hover:scale-105 transition-all duration-300">
              <Users className="mr-2 h-5 w-5" />
              {t('learnMore')}
            </Button>
          </Link>
        </div>

        {/* Verifiable product capabilities */}
        <div className="mx-auto mt-16 grid max-w-5xl grid-cols-1 overflow-hidden rounded-2xl border border-white/80 bg-white/75 text-left shadow-xl shadow-slate-200/50 backdrop-blur sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'AI + Rules', title: tr('理解与精确执行', 'Understand & Execute'), text: tr('AI 识别内容，规则引擎控制格式', 'AI reads content; rules control formatting') },
            { label: 'Word XML', title: tr('实测最终文件', 'Inspect the Final File'), text: tr('直接核对 DOCX 页面与分栏参数', 'Verify DOCX page and column settings directly') },
            { label: 'Loop', title: 'Loop Engineering', text: tr('生成、验证、修正、再次验证', 'Generate, validate, correct, validate again') },
            { label: 'Content', title: tr('保留原文对象', 'Preserve Document Objects'), text: tr('尽可能保留图片、表格与公式', 'Keep figures, tables, and equations intact') },
          ].map((item, index) => (
            <div key={item.label} className={`p-5 ${index ? 'border-t border-slate-200 sm:border-l sm:border-t-0' : ''} ${index === 2 ? 'lg:border-l' : ''}`}>
              <div className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[#FF6F61]">{item.label}</div>
              <div className="mt-2 font-semibold text-gray-900">{item.title}</div>
              <div className="mt-1 text-xs leading-5 text-gray-500">{item.text}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white py-20">
        <div className="container mx-auto px-6">
          <div className="mx-auto max-w-3xl text-center">
            <span className="text-sm font-semibold uppercase tracking-[0.2em] text-[#00796B]">{tr('为什么需要 StyleGPT', 'Why StyleGPT Matters')}</span>
            <h2 className="mt-4 text-3xl font-bold text-gray-900 md:text-4xl">
              {tr('研究成果不应被复杂格式拖慢', 'Your research should not be slowed down by formatting')}
            </h2>
            <p className="mt-5 text-lg leading-8 text-gray-600">
              {tr('会议与期刊的页面、字体、分栏和引用规则往往细碎且严格。StyleGPT 把模板识别、内容结构分析、格式套用和最终检查放进同一个流程，让您把时间留给研究本身。', 'Conference and journal requirements are detailed and unforgiving. StyleGPT brings template analysis, document structure recognition, formatting, and final validation into one workflow—so you can focus on the research itself.')}
            </p>
            <div className="mt-8 flex items-start gap-4 rounded-2xl border border-[#00796B]/20 bg-[#00796B]/5 p-5 text-left">
              <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[#00796B]" />
              <p className="text-sm leading-6 text-gray-700">
                <strong className="font-semibold text-gray-900">{tr('格式合规不是装饰，而是投稿流程的一部分。', 'Formatting compliance is not decoration—it is part of submission readiness.')}</strong>{' '}
                {tr('一次遗漏的分栏、边距或命名样式都可能带来退修。把规则交给可重复执行的系统，能让每次提交更稳定、更容易核对。', 'A missed column setting, margin, or named style can cause avoidable revisions. A repeatable formatting workflow makes every submission more consistent and easier to verify.')}
              </p>
            </div>
          </div>
          <div className="mx-auto mt-12 grid max-w-6xl gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: FileWarning, title: tr('降低投稿风险', 'Reduce submission risk'), text: tr('减少因边距、分栏、字号或引用格式不合规造成的返工。', 'Reduce rework caused by incorrect margins, columns, typography, or references.') },
              { icon: Clock3, title: tr('节省机械劳动', 'Save manual effort'), text: tr('不用逐段调整 Word 样式，也不用反复对照冗长的作者指南。', 'Stop restyling paragraphs by hand or repeatedly checking long author guides.') },
              { icon: Layers3, title: tr('保护原文内容', 'Preserve your content'), text: tr('套用格式时尽可能保留文章中的图片、表格、公式和结构。', 'Keep figures, tables, equations, and document structure intact while formatting.') },
              { icon: ShieldCheck, title: tr('结果可以核对', 'Verify the result'), text: tr('通过最终文档预览检查真实分页，而不是只看近似的网页效果。', 'Review the final document pagination instead of relying on an approximate web mockup.') },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00796B]/10 text-[#00796B]"><Icon className="h-5 w-5" /></div>
                <h3 className="mt-5 font-semibold text-gray-900">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-gray-600">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="py-20 bg-gradient-to-b from-white to-gray-50">
        <div className="container mx-auto px-6">
          <div className="text-center mb-16">
            <h2 className="text-4xl font-bold text-gray-900 mb-4">{t('features')}</h2>
            <p className="text-xl text-gray-600 max-w-3xl mx-auto">
              {tr('结合 AI 结构识别与确定性文档规则，完成从分析到导出的排版流程', 'Combine AI structure recognition with deterministic document rules from analysis through export')}
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8 max-w-6xl mx-auto">
            {/* Feature 1 */}
            <Card className="border-0 shadow-xl hover:shadow-2xl transition-shadow duration-300 transform hover:-translate-y-2">
              <CardHeader>
                <div className="w-16 h-16 bg-[#FF6F61]/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <Upload className="h-8 w-8 text-[#FF6F61]" />
                </div>
                <CardTitle className="text-2xl text-center">{t('smartUpload')}</CardTitle>
                <CardDescription className="text-center">{t('smartUploadDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="text-center text-gray-600">
                {tr('上传 Word 文章并选择模板或描述格式要求，系统自动识别内容结构与排版目标。', 'Upload a Word manuscript, choose a template or describe the requirements, and let the system identify its structure and formatting target.')}
              </CardContent>
            </Card>

            {/* Feature 2 */}
            <Card className="border-0 shadow-xl hover:shadow-2xl transition-shadow duration-300 transform hover:-translate-y-2">
              <CardHeader>
                <div className="w-16 h-16 bg-[#F1C40F]/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <RefreshCw className="h-8 w-8 text-[#F1C40F]" />
                </div>
                <CardTitle className="text-2xl text-center">{t('loopEngineering')}</CardTitle>
                <CardDescription className="text-center">{t('loopEngineeringDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="text-center text-gray-600">
                {tr('Loop Engineering 同时作用于内容与最终文件：AI 识别后验证文章结构；DOCX 生成后实测页面、边距与分栏，发现偏差便自动修正并再次验证。', 'Loop Engineering works on both content and the final file: AI recognition is structurally validated, then the generated DOCX is inspected for page size, margins, and columns, corrected when needed, and validated again.')}
              </CardContent>
            </Card>

            {/* Feature 3 */}
            <Card className="border-0 shadow-xl hover:shadow-2xl transition-shadow duration-300 transform hover:-translate-y-2">
              <CardHeader>
                <div className="w-16 h-16 bg-[#4DB6AC]/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <Eye className="h-8 w-8 text-[#4DB6AC]" />
                </div>
                <CardTitle className="text-2xl text-center">{t('previewExport')}</CardTitle>
                <CardDescription className="text-center">{t('previewExportDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="text-center text-gray-600">
                {tr('直接预览最终 Word 文档的真实分页，支持必要的微调与下载。', 'Preview the real pagination of the final Word document, make necessary adjustments, and download it.')}
              </CardContent>
            </Card>
          </div>

          {/* How It Works Section */}
          <div className="mt-24 text-center">
            <h2 className="text-4xl font-bold text-gray-900 mb-4">{t('howItWorks')}</h2>
            <p className="text-xl text-gray-600 max-w-3xl mx-auto mb-12">
              {tr('简单三步，获得规范排版文档', 'Three steps to a submission-ready document')}
            </p>

            <div className="grid md:grid-cols-3 gap-8 max-w-5xl mx-auto">
              <div className="space-y-4">
                <div className="w-20 h-20 bg-[#FF6F61] text-white rounded-full flex items-center justify-center text-2xl font-bold mx-auto">
                  1
                </div>
                <h3 className="text-xl font-bold text-gray-900">{tr('上传文档', 'Upload')}</h3>
                <p className="text-gray-600">{tr('上传 Word 文章并选择模板或格式要求', 'Upload a Word manuscript and choose a template or requirements')}</p>
              </div>

              <div className="space-y-4">
                <div className="w-20 h-20 bg-[#F1C40F] text-white rounded-full flex items-center justify-center text-2xl font-bold mx-auto">
                  2
                </div>
                <h3 className="text-xl font-bold text-gray-900">{tr('分析并排版', 'Analyze & Format')}</h3>
                <p className="text-gray-600">{tr('AI 识别内容，确定性规则负责文档格式', 'AI recognizes content; deterministic rules apply the format')}</p>
              </div>

              <div className="space-y-4">
                <div className="w-20 h-20 bg-[#4DB6AC] text-white rounded-full flex items-center justify-center text-2xl font-bold mx-auto">
                  3
                </div>
                <h3 className="text-xl font-bold text-gray-900">{tr('预览与导出', 'Preview & Export')}</h3>
                <p className="text-gray-600">{tr('核对最终分页并下载 Word 文档', 'Review final pagination and download the Word document')}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy Promise */}
      <section className="bg-[#4DB6AC]/10 py-8">
        <div className="container mx-auto px-6">
          <div className="flex items-center justify-center space-x-3 text-[#00796B]">
            <Shield className="h-6 w-6" />
            <p className="text-center text-lg font-medium">
              {t('privacyPromise')}
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-gray-900 text-white py-8">
        <div className="container mx-auto px-6">
          <div className="flex flex-col md:flex-row justify-between items-center">
            <div className="flex items-center space-x-2 mb-4 md:mb-0">
              <Image src="/logo.png" alt="StyleGPT Logo" width={30} height={30} className="rounded" />
              <span className="text-xl font-bold">Style<span className="text-[#FF6F61]">GPT</span></span>
            </div>
            <div className="text-gray-400 text-sm">
              © 2026 StyleGPT. {tr('保留所有权利。隐私承诺：您的文档仅用于排版处理', 'All rights reserved. Privacy: your document is used only for formatting.')}
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default function Home() {
  return <HomeContent />
}
