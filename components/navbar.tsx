"use client"

import Image from "next/image"
import { Button } from "@/components/ui/button"
import { LanguageSwitcher } from "@/components/language-switcher"
import { SimpleUserNav } from "@/components/simple-user-nav"
import Link from "next/link"
import { useLanguage } from "@/lib/language-context"

export function Navbar() {
  const { tr } = useLanguage()
  return (
    <nav className="container mx-auto px-6 py-4">
      <div className="flex items-center justify-between">
        {/* Logo and Brand */}
        <div className="flex items-center space-x-2">
          <Link href="/" className="flex items-center space-x-2">
            <Image 
              src="/logo.png" 
              alt="StyleGPT Logo" 
              width={40} 
              height={40} 
              className="rounded-lg"
            />
            <span className="text-2xl font-bold text-gray-800">
              Style<span className="text-[#FF6F61]">GPT</span>
            </span>
          </Link>
        </div>

        {/* Navigation Links */}
        <div className="hidden md:flex items-center space-x-6">
          <Link href="/" className="text-sm text-gray-600 hover:text-gray-900">
            {tr('首页', 'Home')}
          </Link>
          <Link href="/upload" className="text-sm text-gray-600 hover:text-gray-900">
            {tr('文档排版', 'Format Document')}
          </Link>
          <Link href="/history" className="text-sm text-gray-600 hover:text-gray-900">
            {tr('历史记录', 'History')}
          </Link>
        </div>

        {/* Right Side Actions (头像永远在右上角) */}
        <div className="flex items-center space-x-4">
          <LanguageSwitcher />
          <SimpleUserNav />
          <Link href="/upload">
            <Button className="bg-[#FF6F61] hover:bg-[#FF6F61]/90 rounded-xl px-6 hidden md:inline-flex">
              {tr('开始使用', 'Get Started')}
            </Button>
          </Link>
        </div>
      </div>

      {/* Mobile Navigation */}
      <div className="flex md:hidden items-center justify-between mt-4 pt-4 border-t">
        <div className="flex space-x-4">
          <Link href="/upload" className="text-sm text-gray-600 hover:text-gray-900">
            {tr('文档排版', 'Format')}
          </Link>
          <Link href="/history" className="text-sm text-gray-600 hover:text-gray-900">
            {tr('历史记录', 'History')}
          </Link>
        </div>
        <div className="flex items-center space-x-2">
          <SimpleUserNav />
          <Link href="/upload">
            <Button size="sm" className="bg-[#FF6F61] hover:bg-[#FF6F61]/90">
              {tr('开始使用', 'Get Started')}
            </Button>
          </Link>
        </div>
      </div>
    </nav>
  )
}
