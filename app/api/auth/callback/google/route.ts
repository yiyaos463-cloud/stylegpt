import { NextRequest, NextResponse } from 'next/server'
import { users, addUser, printDbStatus } from '@/lib/mock-db'
import { createOAuthSuccessResponse } from '@/lib/oauth-success-response'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const encodedState = searchParams.get('state') || 'http%3A%2F%2Flocalhost%3A3000'
    const state = decodeURIComponent(encodedState) || 'http://localhost:3000'
    
    if (!code) {
      console.log('Google OAuth回调缺少code参数:', searchParams.toString())
      return NextResponse.redirect(new URL('/login?error=google_auth_failed', request.url))
    }
    
    const googleClientId = process.env.GOOGLE_CLIENT_ID
    const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET
    
    if (!googleClientId || !googleClientSecret || 
        googleClientId === 'your_google_client_id_here' || 
        googleClientSecret === 'your_google_client_secret_here') {
      
      // 如果没有配置，模拟成功登录
      console.log('📝 Google OAuth未配置，模拟成功登录')
      
      // 生成模拟用户
      const mockEmail = `google_user_${Date.now()}@example.com`
      const userId = `google_${Date.now()}`
      
      // 创建模拟用户数据
      const userData = {
        id: userId,
        email: mockEmail,
        password: '', // OAuth用户不需要密码
        name: 'Google User',
        oauthProvider: 'google' as const,
        createdAt: new Date().toISOString(),
        verified: true
      }
      
      addUser(userData)
      
      return createOAuthSuccessResponse(request, state, 'google', userData)
    }
    
    // 使用明确的redirect_uri，优先使用环境变量中的GOOGLE_REDIRECT_URI
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000'}/api/auth/callback/google`
    
    console.log('Google OAuth配置:', {
      clientId: googleClientId ? '已设置' : '未设置',
      clientSecret: googleClientSecret ? '已设置' : '未设置',
      redirectUri: redirectUri,
      originalState: encodedState,
      decodedState: state
    })
    
    // 交换授权码获取访问令牌
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        code,
        client_id: googleClientId,
        client_secret: googleClientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    })
    
    const tokenData = await tokenResponse.json()
    
    if (!tokenResponse.ok) {
      console.error('Google OAuth token交换失败:', tokenData)
      return NextResponse.redirect(new URL('/login?error=google_token_failed', request.url))
    }
    
    // 获取用户信息
    const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    })
    
    const userInfo = await userInfoResponse.json()
    
    if (!userInfoResponse.ok) {
      console.error('获取Google用户信息失败:', userInfo)
      return NextResponse.redirect(new URL('/login?error=google_user_info_failed', request.url))
    }
    
    // 检查用户是否已存在
    let user = users[userInfo.email]
    
    if (!user) {
      // 创建新用户
      const userId = `google_${Date.now()}`
      const newUser = {
        id: userId,
        email: userInfo.email,
        name: userInfo.name,
        picture: userInfo.picture,
        oauthProvider: 'google' as const,
        oauthId: userInfo.id,
        createdAt: new Date().toISOString(),
        verified: true,
        password: '' // OAuth用户不需要密码
      }
      addUser(newUser)
      user = newUser
    }
    
    console.log(`✅ Google OAuth登录成功: ${userInfo.email}`)
    
    // 创建用户对象
    const userData = {
      id: user.id,
      email: userInfo.email,
      password: '', // OAuth用户不需要密码
      name: userInfo.name,
      picture: userInfo.picture,
      verified: true,
      oauthProvider: 'google' as const,
      createdAt: user.createdAt || new Date().toISOString()
    }
    
    return createOAuthSuccessResponse(request, state, 'google', userData)
    
  } catch (error) {
    console.error('Google OAuth回调时出错:', error)
    return NextResponse.redirect(new URL('/login?error=google_oauth_error', request.url))
  }
}
