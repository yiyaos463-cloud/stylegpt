"use client"

import { useState, useEffect } from "react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Mail, Lock, Eye, EyeOff, CheckCircle, Loader2, LogOut } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAuth, isValidEmail, validatePassword } from "@/lib/auth-utils"
import { useLanguage } from "@/lib/language-context"


export default function LoginPage() {
  const router = useRouter()
  const { user, logout, isAuthenticated, login } = useAuth()
  const { language, tr } = useLanguage()
  const [showPassword, setShowPassword] = useState(false)
  const [isSignUp, setIsSignUp] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [verificationCode, setVerificationCode] = useState("")
  const [isCodeSent, setIsCodeSent] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)
  const [isGitHubLoading, setIsGitHubLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [countdown, setCountdown] = useState(0)

  const handleSendCode = async () => {
    if (!email) {
      setError(tr("请输入邮箱地址", "Enter your email address"))
      return
    }

    if (!isValidEmail(email)) {
      setError(tr("请输入有效的邮箱地址", "Enter a valid email address"))
      return
    }

    setIsLoading(true)
    setError(null)
    setSuccess(null)
    
    try {
      const response = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      })

      const data = await response.json().catch(() => ({
        error: tr('服务器返回了无效响应，请稍后重试', 'The server returned an invalid response. Please try again.'),
      }))

      if (response.ok && data.success) {
        setSuccess(tr("验证码已发送到您的邮箱，请查收", "A verification code has been sent to your email"))
        setIsCodeSent(true)
        setCountdown(60) // 60秒倒计时
        
        // 开始倒计时
        const interval = setInterval(() => {
          setCountdown((prev) => {
            if (prev <= 1) {
              clearInterval(interval)
              setIsCodeSent(false)
              return 0
            }
            return prev - 1
          })
        }, 1000)
        
        // 仅记录验证码到控制台，不显示在页面上
        if (data.code && process.env.NODE_ENV === 'development') {
          console.log(`📧 开发环境验证码: ${data.code}`)
        }
      } else {
        setError(data.error || tr('发送验证码失败', 'Could not send the verification code'))
      }
    } catch (error) {
      console.error('发送验证码时出错:', error)
      setError(tr("网络错误，请稍后重试", "Network error. Please try again later."))
    } finally {
      setIsLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    
    // 验证输入
    if (!isValidEmail(email)) {
      setError(tr("请输入有效的邮箱地址", "Enter a valid email address"))
      return
    }

    const passwordValidation = validatePassword(password)
    if (!passwordValidation.isValid) {
      setError(language === 'en' ? "Password must contain at least 6 characters" : (passwordValidation.message || "密码无效"))
      return
    }

    if (isSignUp && !verificationCode) {
      setError(tr("请输入验证码", "Enter the verification code"))
      return
    }

    setIsLoading(true)

    try {
      if (isSignUp) {
        // 注册逻辑
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email, password, verificationCode }),
        })

        const data = await response.json()

        if (response.ok) {
          setSuccess(tr("注册成功！正在自动登录…", "Account created. Signing you in…"))
          
          // 创建用户对象并登录
          const userData = {
            id: data.user?.id || `user_${Date.now()}`,
            email: email,
            name: email.split('@')[0],
            verified: true,
            createdAt: new Date().toISOString()
          }

          // 存储到localStorage并调用login函数更新React状态
          if (typeof window !== 'undefined') {
            localStorage.setItem('user_email', email)
            localStorage.setItem('user_authenticated', 'true')
            localStorage.setItem('user_info', JSON.stringify(userData))
            
            if (data.token) {
              localStorage.setItem('auth_token', data.token)
            }
          }

          // 调用login函数更新React状态
          login(userData)

          setTimeout(() => {
            router.refresh()
            router.push('/')
          }, 1500)
        } else {
          setError(language === 'en' ? "Registration failed. Check the verification code and try again." : (data.error || "注册失败，请检查验证码是否正确"))
        }
      } else {
        // 邮箱登录逻辑
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email, password }),
        })

        const data = await response.json()

        if (response.ok) {
          // 创建用户对象
          const userData = {
            id: data.user?.id || `user_${Date.now()}`,
            email: email,
            name: email.split('@')[0],
            verified: data.user?.verified || true,
            createdAt: new Date().toISOString()
          }

          // 存储到localStorage
          if (typeof window !== 'undefined') {
            localStorage.setItem('user_email', email)
            localStorage.setItem('user_authenticated', 'true')
            localStorage.setItem('user_info', JSON.stringify(userData))
            
            if (data.token) {
              localStorage.setItem('auth_token', data.token)
            }
          }

          // 调用login函数更新React状态
          login(userData)
          
          setSuccess(tr("登录成功！", "Signed in successfully"))
          setTimeout(() => {
            router.refresh()
            router.push('/')
          }, 1000)
        } else {
          setError(language === 'en' ? "The email or password is incorrect" : (data.error || "邮箱或密码不正确"))
        }
      }
    } catch (error) {
      console.error('提交时出错:', error)
      setError(tr("网络错误，请稍后重试", "Network error. Please try again later."))
    } finally {
      setIsLoading(false)
    }
  }

  const handleGoogleLogin = async () => {
    setIsGoogleLoading(true)
    setError(null)
    setSuccess(null)
    
    try {
      // 先跳转到loading页面，然后重定向到Google OAuth
      const redirectUri = encodeURIComponent(window.location.origin)
      const loadingUrl = `/oauth-loading?provider=google&state=${redirectUri}`
      window.location.href = loadingUrl
      
      // 如果跳转失败，3秒后重置状态
      setTimeout(() => {
        setIsGoogleLoading(false)
      }, 3000)
      
    } catch (error) {
      console.error('Google登录时出错:', error)
      setError(tr("Google登录失败，请稍后重试", "Google sign-in failed. Please try again."))
      setIsGoogleLoading(false)
    }
  }

  const handleGitHubLogin = async () => {
    setIsGitHubLoading(true)
    setError(null)
    setSuccess(null)
    
    try {
      // 先跳转到loading页面，然后重定向到GitHub OAuth
      const redirectUri = encodeURIComponent(window.location.origin)
      const loadingUrl = `/oauth-loading?provider=github&state=${redirectUri}`
      window.location.href = loadingUrl
      
      // 如果跳转失败，3秒后重置状态
      setTimeout(() => {
        setIsGitHubLoading(false)
      }, 3000)
      
    } catch (error) {
      console.error('GitHub登录时出错:', error)
      setError(tr("GitHub登录失败，请稍后重试", "GitHub sign-in failed. Please try again."))
      setIsGitHubLoading(false)
    }
  }

  // 如果已经登录，显示欢迎信息
  if (isAuthenticated && user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-primary/5 via-white to-secondary/5 flex items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-2xl">{tr('欢迎回来！', 'Welcome back!')}</CardTitle>
            <CardDescription>{tr('您已经成功登录', 'You are signed in')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="text-center">
              <div className="w-16 h-16 mx-auto mb-4 bg-primary/10 rounded-full flex items-center justify-center">
                {user?.oauthProvider === 'google' ? (
                  <div className="text-2xl">G</div>
                ) : user?.oauthProvider === 'github' ? (
                  <div className="text-2xl">🐙</div>
                ) : (
                  <Mail className="h-8 w-8 text-primary" />
                )}
              </div>
              <h3 className="text-xl font-bold">{user?.name || user?.email?.split('@')[0]}</h3>
              <p className="text-gray-600">{user?.email}</p>
              <div className="mt-2 text-sm text-gray-500">
                {tr('登录方式：', 'Sign-in method: ')}{user?.oauthProvider === 'google' ? tr('Google账号', 'Google') : user?.oauthProvider === 'github' ? tr('GitHub账号', 'GitHub') : tr('邮箱登录', 'Email')}
              </div>
            </div>
            
            <div className="space-y-3">
              <Link href="/upload" className="block">
                <Button className="w-full">{tr('开始文档排版', 'Format a Document')}</Button>
              </Link>
              <Link href="/history" className="block">
                <Button variant="outline" className="w-full">{tr('查看历史记录', 'View History')}</Button>
              </Link>
              <Button 
                variant="outline" 
                className="w-full text-red-600 hover:text-red-700 hover:bg-red-50"
                onClick={logout}
              >
                <LogOut className="mr-2 h-4 w-4" />
                {tr('退出登录', 'Sign Out')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/5 via-white to-secondary/5 flex items-center justify-center p-6">
      <div className="max-w-6xl mx-auto">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          {/* Left Column - Branding */}
          <div className="space-y-8">
            <Link href="/" className="flex items-center space-x-3">
              <Image src="/logo.png" alt="StyleGPT Logo" width={60} height={60} className="rounded-lg" />
              <span className="text-4xl font-bold text-gray-800">Style<span className="text-primary">GPT</span></span>
            </Link>
            
            <div className="space-y-6">
              <h1 className="text-4xl font-bold text-gray-900">
                {isSignUp ? tr("加入StyleGPT", "Join StyleGPT") : tr("欢迎回来", "Welcome Back")}
              </h1>
              <p className="text-lg text-gray-600">
                {isSignUp 
                  ? tr("开始使用AI智能文档排版，让格式不再困扰您的创作", "Start formatting documents with AI-assisted structure recognition")
                  : tr("登录您的账户，继续使用AI智能文档排版服务", "Sign in to continue using StyleGPT")}
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-center space-x-3">
                <CheckCircle className="h-6 w-6 text-success" />
                <span className="text-gray-700">{tr('智能 AI 解析格式要求', 'AI-assisted requirement analysis')}</span>
              </div>
              <div className="flex items-center space-x-3">
                <CheckCircle className="h-6 w-6 text-success" />
                <span className="text-gray-700">{tr('验证与修正闭环提高质量', 'Validation and correction loop for quality')}</span>
              </div>
              <div className="flex items-center space-x-3">
                <CheckCircle className="h-6 w-6 text-success" />
                <span className="text-gray-700">{tr('隐私承诺：不上传至任何查重数据库', 'Privacy: never uploaded to plagiarism databases')}</span>
              </div>
            </div>

            <div className="bg-success/10 border border-success/20 rounded-lg p-4">
              <p className="text-dark text-sm">
                <span className="font-medium">{tr('隐私承诺：', 'Privacy: ')}</span>
                {tr('您的文档仅用于排版处理，不会上传至任何查重或AI检测数据库。所有处理完成后，文件将在24小时内自动从服务器删除。', 'Your document is used only for formatting and is never uploaded to plagiarism or AI-detection databases. Server-side files are removed within 24 hours after processing.')}
              </p>
            </div>
          </div>

          {/* Right Column - Login Form */}
          <Card className="border-0 shadow-xl">
            <CardHeader className="space-y-1">
              <CardTitle className="text-2xl">
                {isSignUp ? tr("注册新账户", "Create an Account") : tr("登录您的账户", "Sign In")}
              </CardTitle>
              <CardDescription>
                {isSignUp 
                  ? tr("输入您的信息创建账户", "Enter your details to create an account")
                  : tr("使用邮箱或Google账户登录", "Continue with email, Google, or GitHub")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Error and Success Messages */}
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md">
                  {error}
                </div>
              )}
              {success && (
                <div className="bg-success/10 border border-success/20 text-dark px-4 py-3 rounded-md">
                  {success}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-8">
                {/* Email Input */}
                <div className="space-y-4">
                  <Label htmlFor="email" className="text-gray-700 font-medium">{tr('邮箱地址', 'Email Address')}</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-5 w-5 text-gray-400" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10 h-12 rounded-lg border-gray-300 focus:border-[#FF6F61] focus:ring-1 focus:ring-[#FF6F61] transition-all duration-200"
                      required
                    />
                  </div>
                </div>

                {/* Password Input */}
                <div className="space-y-4">
                  <Label htmlFor="password" className="text-gray-700 font-medium">{tr('密码', 'Password')}</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 h-5 w-5 text-gray-400" />
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder={tr('输入密码', 'Enter your password')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pl-10 h-12 rounded-lg border-gray-300 focus:border-[#FF6F61] focus:ring-1 focus:ring-[#FF6F61] transition-all duration-200"
                      required
                      minLength={6}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3 hover:bg-gray-100 p-1 rounded transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="h-5 w-5 text-gray-400" />
                      ) : (
                        <Eye className="h-5 w-5 text-gray-400" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Verification Code (for sign up) */}
                {isSignUp && (
                  <div className="space-y-4">
                    <Label htmlFor="verificationCode" className="text-gray-700 font-medium">{tr('邮箱验证码', 'Email Verification Code')}</Label>
                    <div className="flex space-x-3">
                      <Input
                        id="verificationCode"
                        type="text"
                        placeholder={tr('输入6位验证码', 'Enter the 6-digit code')}
                        value={verificationCode}
                        onChange={(e) => setVerificationCode(e.target.value)}
                        maxLength={6}
                        className="flex-1 h-12 rounded-lg border-gray-300 focus:border-[#FF6F61] focus:ring-1 focus:ring-[#FF6F61] transition-all duration-200"
                        required
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleSendCode}
                        disabled={isCodeSent || isLoading || !email}
                        className="h-12 border-gray-300 hover:border-gray-400 hover:bg-gray-50 transition-all duration-300 rounded-lg hover:scale-[1.02] active:scale-[0.98]"
                      >
                        {isLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isCodeSent ? (
                          tr(`${countdown}秒后重试`, `Retry in ${countdown}s`)
                        ) : (
                          tr("发送验证码", "Send Code")
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-gray-500 pl-1">
                      {tr('验证码将发送到您的邮箱，有效期为10分钟', 'The code will be sent to your email and remains valid for 10 minutes')}
                    </p>
                  </div>
                )}

                {/* Submit Button */}
                <Button 
                  type="submit"
                  className="w-full h-12 bg-[#FF6F61] hover:bg-[#FF6F61]/90 text-white transition-all duration-300 rounded-lg hover:scale-[1.02] active:scale-[0.98] shadow-md hover:shadow-lg"
                  disabled={isLoading || !email || !password || (isSignUp && !verificationCode)}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {isSignUp ? tr("注册中...", "Creating account...") : tr("登录中...", "Signing in...")}
                    </>
                  ) : (
                    isSignUp ? tr("注册账户", "Create Account") : tr("登录", "Sign In")
                  )}
                </Button>
              </form>

              {/* Divider */}
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-300"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white text-gray-500">{tr('或使用第三方登录', 'Or continue with')}</span>
                </div>
              </div>

              {/* OAuth Buttons */}
              <div className="grid grid-cols-2 gap-3">
                <Button 
                  variant="outline" 
                  className="w-full h-12 bg-white hover:bg-gray-50 text-gray-700 hover:text-gray-900 border border-gray-300 hover:border-gray-400 transition-all duration-300 rounded-lg hover:scale-[1.02] active:scale-[0.98] shadow-sm hover:shadow focus:ring-0 focus:ring-offset-0" 
                  onClick={handleGoogleLogin}
                  disabled={isGoogleLoading}
                >
                  <div className="flex items-center justify-center">
                    {isGoogleLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <svg className="mr-2 h-5 w-5" viewBox="0 0 24 24">
                          <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                          <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                        </svg>
                        Google
                      </>
                    )}
                  </div>
                </Button>
                <Button 
                  variant="outline" 
                  className="w-full h-12 bg-white hover:bg-gray-50 text-gray-700 hover:text-gray-900 border border-gray-300 hover:border-gray-400 transition-all duration-300 rounded-lg hover:scale-[1.02] active:scale-[0.98] shadow-sm hover:shadow focus:ring-0 focus:ring-offset-0"
                  onClick={handleGitHubLogin}
                  disabled={isGitHubLoading}
                >
                  <div className="flex items-center justify-center">
                    {isGitHubLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <svg className="mr-2 h-5 w-5" viewBox="0 0 24 24">
                          <path fill="currentColor" d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                        </svg>
                        GitHub
                      </>
                    )}
                  </div>
                </Button>
              </div>

              {/* Toggle Sign Up/Login */}
              <div className="text-center">
                <p className="text-sm text-gray-600">
                  {isSignUp ? tr("已有账户？", "Already have an account?") : tr("还没有账户？", "New to StyleGPT?")}
                  <button
                    type="button"
                    onClick={() => setIsSignUp(!isSignUp)}
                    className="ml-1 text-primary hover:text-primary/80 font-medium hover:underline transition-colors"
                  >
                    {isSignUp ? tr("立即登录", "Sign In") : tr("注册新账户", "Create an Account")}
                  </button>
                </p>
              </div>

              {/* Privacy Notice */}
              <div className="border-t border-gray-200 pt-4">
                <p className="text-xs text-gray-500 text-center">
                  {tr('点击继续即表示您同意我们的', 'By continuing, you agree to our')}
                  <Link href="/privacy" className="text-primary hover:text-primary/80 mx-1">
                    {tr('隐私政策', 'Privacy Policy')}
                  </Link>
                  {tr('和', 'and')}
                  <Link href="/terms" className="text-primary hover:text-primary/80 mx-1">
                    {tr('服务条款', 'Terms of Service')}
                  </Link>
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Footer */}
        <div className="mt-12 text-center">
          <div className="flex items-center justify-center space-x-2 mb-4">
            <Image src="/logo.png" alt="StyleGPT Logo" width={20} height={20} className="rounded" />
            <span className="text-lg font-bold">Style<span className="text-primary">GPT</span></span>
          </div>
          <div className="text-gray-400 text-sm">
            © 2026 StyleGPT. {tr('保留所有权利。智能文档排版系统', 'All rights reserved. Intelligent document formatting.')}
          </div>
        </div>
      </div>
    </div>
  )
}
