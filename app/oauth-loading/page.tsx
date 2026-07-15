"use client"

import { useEffect, useState, Suspense } from "react"
import Image from "next/image"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2, CheckCircle, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLanguage } from "@/lib/language-context"
import { setCurrentUser, type UserData } from "@/lib/user-database"

function decodeOAuthUser(value: string | null): UserData | null {
  if (!value) return null
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const bytes = Uint8Array.from(window.atob(padded), character => character.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as UserData
  } catch (error) {
    console.error('OAuth用户数据解析失败:', error)
    return null
  }
}

function OAuthLoadingContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { tr } = useLanguage()
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading")
  const [message, setMessage] = useState("")
  const [provider, setProvider] = useState<"google" | "github" | "unknown">("unknown")
  
  useEffect(() => {
    // 从URL参数获取信息
    const providerParam = searchParams.get('provider')
    const stateParam = searchParams.get('state') || '/'
    const errorParam = searchParams.get('error')
    const successParam = searchParams.get('success')
    
    if (providerParam === 'google' || providerParam === 'github') {
      setProvider(providerParam)
    }
    
    if (errorParam) {
      setStatus("error")
      setMessage(tr("登录失败，请稍后重试", "Sign-in failed. Please try again later."))
      setTimeout(() => {
        router.push('/login')
      }, 3000)
      return
    }
    
    if (successParam === 'true') {
      // OAuth回调成功，显示成功状态
      setStatus("success")
      setMessage(tr("登录成功！正在跳转…", "Signed in. Redirecting…"))
      
      // 从cookies获取用户数据并保存到数据库
      const getCookie = (name: string) => {
        const value = `; ${document.cookie}`
        const parts = value.split(`; ${name}=`)
        if (parts.length === 2) {
          const cookieValue = parts.pop()?.split(';').shift()
          // 对邮箱进行URL解码，处理%40等问题
          return cookieValue ? decodeURIComponent(cookieValue) : null
        }
        return null
      }
      
      const userEmail = getCookie('user_email')
      const isAuthenticated = getCookie('user_authenticated')
      const oauthProvider = getCookie('oauth_provider') as 'google' | 'github' | null
      const oauthUser = decodeOAuthUser(getCookie('oauth_user'))
      
      if (userEmail && isAuthenticated === 'true') {
        const userData: UserData = oauthUser || {
          id: `${oauthProvider || providerParam || 'user'}_${Date.now()}`,
          email: userEmail,
          name: userEmail.split('@')[0],
          verified: true,
          oauthProvider: oauthProvider || (providerParam === 'google' || providerParam === 'github' ? providerParam : undefined),
          createdAt: new Date().toISOString(),
        }

        // Use the same canonical session writer as email/password login. It
        // updates stylegpt_current_user plus all compatibility keys atomically.
        setCurrentUser(userData)
        document.cookie = 'oauth_user=; Max-Age=0; path=/'
        console.log('✅ OAuth用户已保存:', userData.email)
      } else {
        setStatus('error')
        setMessage(tr('登录状态写入失败，请重新登录', 'Could not save the sign-in session. Please sign in again.'))
        return
      }
      
      // 设置localStorage并跳转，刷新页面以确保状态更新
      setTimeout(() => {
        const decodedState = decodeURIComponent(stateParam)
        // 先刷新当前页面以触发useAuth的状态更新
        window.location.href = decodedState
      }, 1500)
      
      return
    }
    
    // 初始状态：显示loading，然后跳转到实际的OAuth URL
    setMessage(tr(`${providerParam === 'google' ? 'Google' : 'GitHub'} 登录中…`, `Signing in with ${providerParam === 'google' ? 'Google' : 'GitHub'}…`))
    
    const timer = setTimeout(() => {
      // 跳转到实际的OAuth URL
      if (providerParam === 'google') {
        const googleAuthUrl = `/api/auth/google?redirect_uri=${stateParam}`
        window.location.href = googleAuthUrl
      } else if (providerParam === 'github') {
        const githubAuthUrl = `/api/auth/github?redirect_uri=${stateParam}`
        window.location.href = githubAuthUrl
      } else {
        // 如果provider未知，返回登录页面
        router.push('/login')
      }
    }, 1500) // 显示1.5秒loading动画
    
    return () => clearTimeout(timer)
  }, [router, searchParams])
  
  const getProviderIcon = () => {
    if (provider === 'google') {
      return (
        <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-lg">
          <svg className="w-12 h-12" viewBox="0 0 24 24">
            <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
        </div>
      )
    } else if (provider === 'github') {
      return (
        <div className="w-20 h-20 bg-gray-900 rounded-full flex items-center justify-center shadow-lg">
          <svg className="w-12 h-12 text-white" viewBox="0 0 24 24">
            <path fill="currentColor" d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
          </svg>
        </div>
      )
    }
    
    return (
      <div className="w-20 h-20 bg-gradient-to-br from-primary/20 to-secondary/20 rounded-full flex items-center justify-center shadow-lg">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
      </div>
    )
  }
  
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/5 via-white to-secondary/5 flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center">
        {/* Logo */}
        <div className="flex justify-center mb-8">
          <div className="flex items-center space-x-3">
            <Image src="/logo.png" alt="StyleGPT Logo" width={50} height={50} className="rounded-lg" />
            <span className="text-3xl font-bold text-gray-800">Style<span className="text-primary">GPT</span></span>
          </div>
        </div>
        
        {/* Loading Card */}
        <div className="bg-white rounded-xl shadow-xl p-8">
          {/* Provider Icon */}
          <div className="flex justify-center mb-6">
            {getProviderIcon()}
          </div>
          
          {/* Status Message */}
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-gray-900 mb-3">
              {status === 'loading' && tr('正在登录…', 'Signing in…')}
              {status === 'success' && tr('登录成功！', 'Signed In')}
              {status === 'error' && tr('登录失败', 'Sign-in Failed')}
            </h2>
            
            <div className="flex items-center justify-center mb-4">
              {status === 'loading' && <Loader2 className="h-6 w-6 text-primary animate-spin mr-2" />}
              {status === 'success' && <CheckCircle className="h-6 w-6 text-[#4DB6AC] mr-2" />}
              {status === 'error' && <AlertCircle className="h-6 w-6 text-[#FF6F61] mr-2" />}
              <p className="text-lg text-gray-700">{message}</p>
            </div>
            
            <p className="text-gray-500">
              {provider === 'google' && tr('正在连接 Google 账户…', 'Connecting to your Google account…')}
              {provider === 'github' && tr('正在连接 GitHub 账户…', 'Connecting to your GitHub account…')}
            </p>
          </div>
          
          {/* Progress Bar */}
          {status === 'loading' && (
            <div className="mb-8">
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-primary rounded-full animate-pulse"
                  style={{ width: status === 'loading' ? '60%' : '100%' }}
                />
              </div>
              <div className="flex justify-between text-xs text-gray-500 mt-2">
                <span>{tr('连接中', 'Connecting')}</span>
                <span>{tr('验证身份', 'Verifying')}</span>
                <span>{tr('完成', 'Done')}</span>
              </div>
            </div>
          )}
          
          {/* Action Buttons */}
          {status === 'error' && (
            <div className="space-y-3">
              <Button
                onClick={() => router.push('/login')}
                className="w-full bg-primary hover:bg-primary/90"
              >
                {tr('返回登录页面', 'Return to Sign In')}
              </Button>
              <Button
                variant="outline"
                onClick={() => window.location.reload()}
                className="w-full"
              >
                {tr('重试登录', 'Try Again')}
              </Button>
            </div>
          )}
          
          {/* Loading Animation */}
          {status === 'loading' && (
            <div className="flex justify-center space-x-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="w-3 h-3 bg-primary rounded-full animate-bounce"
                  style={{ animationDelay: `${i * 0.1}s` }}
                />
              ))}
            </div>
          )}
        </div>
        
        {/* Footer */}
        <div className="mt-8 text-center">
          <p className="text-sm text-gray-500">
            {tr('正在安全地处理您的登录请求…', 'Securely processing your sign-in request…')}
          </p>
          <div className="mt-2 flex items-center justify-center text-xs text-gray-400">
            <div className="w-2 h-2 bg-green-500 rounded-full mr-2"></div>
            {tr('使用安全的 OAuth 2.0 协议', 'Protected by OAuth 2.0')}
          </div>
        </div>
      </div>
    </div>
  )
}

function OAuthFallback() {
  const { tr } = useLanguage()
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <Loader2 className="h-12 w-12 text-primary animate-spin mx-auto mb-4" />
        <p className="text-gray-600">{tr('加载中…', 'Loading…')}</p>
      </div>
    </div>
  )
}

export default function OAuthLoadingPage() {
  return (
    <Suspense fallback={<OAuthFallback />}>
      <OAuthLoadingContent />
    </Suspense>
  )
}
