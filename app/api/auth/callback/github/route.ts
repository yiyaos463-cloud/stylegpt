import { NextRequest, NextResponse } from 'next/server'
import { users, addUser, printDbStatus } from '@/lib/mock-db'
import { createOAuthSuccessResponse } from '@/lib/oauth-success-response'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state') || 'http://localhost:3000'
    
    if (!code) {
      return NextResponse.redirect(new URL('/login?error=github_auth_failed', request.url))
    }
    
    const githubClientId = process.env.GITHUB_CLIENT_ID
    const githubClientSecret = process.env.GITHUB_CLIENT_SECRET
    
    if (!githubClientId || !githubClientSecret || 
        githubClientId === 'your_github_client_id_here' || 
        githubClientSecret === 'your_github_client_secret_here') {
      
      // 如果没有配置，模拟成功登录
      console.log('📝 GitHub OAuth未配置，模拟成功登录')
      
      // 生成模拟用户
      const mockEmail = `github_user_${Date.now()}@example.com`
      const userId = `github_${Date.now()}`
      
      // 创建模拟用户数据
      const userData = {
        id: userId,
        email: mockEmail,
        password: '', // OAuth用户不需要密码
        name: 'GitHub User',
        oauthProvider: 'github' as const,
        createdAt: new Date().toISOString(),
        verified: true
      }
      
      users[mockEmail] = userData
      
      addUser(userData)
      
      return createOAuthSuccessResponse(request, state, 'github', userData)
    }
    
    // 使用明确的redirect_uri，优先使用环境变量中的GITHUB_REDIRECT_URI
    const redirectUri = process.env.GITHUB_REDIRECT_URI || `${process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000'}/api/auth/callback/github`
    
    console.log('GitHub OAuth配置:', {
      clientId: githubClientId ? '已设置' : '未设置',
      clientSecret: githubClientSecret ? '已设置' : '未设置',
      redirectUri: redirectUri
    })
    
    // 交换授权码获取访问令牌
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        client_id: githubClientId,
        client_secret: githubClientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    })
    
    const tokenData = await tokenResponse.json()
    
    if (!tokenResponse.ok || tokenData.error) {
      console.error('GitHub OAuth token交换失败:', tokenData)
      return NextResponse.redirect(new URL('/login?error=github_token_failed', request.url))
    }
    
    // 获取用户信息
    const userInfoResponse = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'User-Agent': 'StyleGPT',
      },
    })
    
    const userInfo = await userInfoResponse.json()
    
    if (!userInfoResponse.ok) {
      console.error('获取GitHub用户信息失败:', userInfo)
      return NextResponse.redirect(new URL('/login?error=github_user_info_failed', request.url))
    }
    
    // 获取用户邮箱
    const emailsResponse = await fetch('https://api.github.com/user/emails', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'User-Agent': 'StyleGPT',
      },
    })
    
    const emails = await emailsResponse.json()
    const primaryEmail = emails.find((email: any) => email.primary && email.verified)?.email || userInfo.email
    
    if (!primaryEmail) {
      console.error('无法获取GitHub用户邮箱')
      return NextResponse.redirect(new URL('/login?error=github_email_failed', request.url))
    }
    
    // 检查用户是否已存在
    let user = users[primaryEmail]
    
    if (!user) {
      // 创建新用户
      const userId = `github_${Date.now()}`
      users[primaryEmail] = {
        id: userId,
        email: primaryEmail,
        password: '', // OAuth用户不需要密码
        name: userInfo.name || userInfo.login,
        picture: userInfo.avatar_url,
        oauthProvider: 'github',
        oauthId: userInfo.id.toString(),
        createdAt: new Date().toISOString(),
        verified: true
      }
      user = users[primaryEmail]
    }
    
    console.log(`✅ GitHub OAuth登录成功: ${primaryEmail}`)
    
    // 创建用户对象
    const userData = {
      id: user.id,
      email: primaryEmail,
      name: userInfo.name || userInfo.login,
      picture: userInfo.avatar_url,
      verified: true,
      oauthProvider: 'github' as const,
      createdAt: user.createdAt || new Date().toISOString()
    }
    
    return createOAuthSuccessResponse(request, state, 'github', userData)
    
  } catch (error) {
    console.error('GitHub OAuth回调时出错:', error)
    return NextResponse.redirect(new URL('/login?error=github_oauth_error', request.url))
  }
}
