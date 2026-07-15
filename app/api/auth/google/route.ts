import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const redirectUri = searchParams.get('redirect_uri') || 'http://localhost:3000'
  
  const googleClientId = process.env.GOOGLE_CLIENT_ID
  
  if (!googleClientId || googleClientId === 'your_google_client_id_here') {
    return NextResponse.redirect(new URL('/login?error=google_not_configured', request.url))
  }
  
  // 使用明确的redirect_uri，优先使用环境变量中的GOOGLE_REDIRECT_URI
  const googleRedirectUri = process.env.GOOGLE_REDIRECT_URI || `${process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000'}/api/auth/callback/google`
  
  console.log('Google OAuth启动:', {
    clientId: googleClientId ? '已设置' : '未设置',
    redirectUri: googleRedirectUri,
    state: redirectUri,
    fullUrl: request.url
  })
  
  // 确保redirect_uri是编码的URL字符串
  const encodedState = encodeURIComponent(redirectUri)
  
  // Google OAuth 2.0 授权端点
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.searchParams.set('client_id', googleClientId)
  authUrl.searchParams.set('redirect_uri', googleRedirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile')
  authUrl.searchParams.set('access_type', 'offline')
  authUrl.searchParams.set('prompt', 'consent')
  authUrl.searchParams.set('state', encodedState)
  
  console.log('Google OAuth URL:', authUrl.toString())
  
  return NextResponse.redirect(authUrl.toString())
}