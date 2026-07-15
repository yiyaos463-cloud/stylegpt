"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { FilePenLine, History, LogOut } from "lucide-react"
import { useAuth } from "@/lib/auth-utils"
import Link from "next/link"
import { useLanguage } from "@/lib/language-context"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"

export function SimpleUserNav() {
  const { user, logout, isLoading } = useAuth()
  const { tr } = useLanguage()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted || isLoading) {
    return (
      <div className="flex items-center space-x-2">
        <div className="h-8 w-8 bg-gray-200 rounded-full animate-pulse"></div>
      </div>
    )
  }

  if (!user) {
    return (
      <Link href="/login">
        <Button className="bg-[#FF6F61] hover:bg-[#FF6F61]/90 text-white rounded-lg px-4 hover:scale-105 active:scale-95 transition-all duration-300">
          {tr('登录/注册', 'Sign in')}
        </Button>
      </Link>
    )
  }

  // 获取用户首字母
  const getUserInitial = () => {
    return user.email.charAt(0).toUpperCase()
  }

  return (
    <div className="flex items-center">
      <div className="relative group">
        {/* 粉色主题圆形头像 - 简洁设计，粗边框 */}
        <button className="h-10 w-10 rounded-full border border-[#FFC7C2] cursor-pointer overflow-hidden transition-all duration-200 hover:border-[#F5A8A1] hover:shadow-sm">
          <Avatar className="h-full w-full">
            <AvatarFallback className="bg-[#FFF0EF] text-[#E65F56] font-semibold">
              {getUserInitial()}
            </AvatarFallback>
          </Avatar>
        </button>
        
        {/* 下拉菜单 - Google 风格 */}
        <div className="absolute right-0 top-full mt-2 w-64 bg-white border border-gray-200 rounded-lg shadow-lg p-0 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 overflow-hidden">
          {/* 用户信息部分 */}
          <div className="p-4 border-b border-gray-100">
            <div className="flex items-center space-x-3">
              <Avatar className="h-10 w-10 shadow-sm">
                <AvatarFallback className="bg-[#FFF0EF] text-[#E65F56] font-semibold">{getUserInitial()}</AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-gray-900 truncate">{user.name || user.email.split('@')[0]}</p>
                <p className="text-sm text-gray-500 truncate">{user.email}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {user.oauthProvider === 'google' ? tr('Google账号登录', 'Signed in with Google') : user.oauthProvider === 'github' ? tr('GitHub账号登录', 'Signed in with GitHub') : tr('邮箱登录', 'Signed in with email')}
                </p>
              </div>
            </div>
          </div>
          
          {/* 菜单选项 */}
          <div className="py-1">
            <Link href="/upload" className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-100">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00796B]/10 text-[#00796B]"><FilePenLine className="h-4 w-4" /></span>
              <span>{tr('文档排版', 'Format Document')}</span>
            </Link>
            <Link href="/history" className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-100">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><History className="h-4 w-4" /></span>
              <span>{tr('历史记录', 'History')}</span>
            </Link>
            <div className="border-t border-gray-100 my-1"></div>
            <button
              onClick={logout}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500"><LogOut className="h-4 w-4" /></span>
              <span>{tr('退出登录', 'Sign Out')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
