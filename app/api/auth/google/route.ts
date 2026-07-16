import { NextRequest, NextResponse } from 'next/server'
import { oauthCallbackUrl, oauthReturnOrigin } from '@/lib/oauth-urls'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const redirectUri = oauthReturnOrigin(request, searchParams.get('redirect_uri'))
  
  const googleClientId = process.env.GOOGLE_CLIENT_ID
  
  if (!googleClientId || googleClientId === 'your_google_client_id_here') {
    return NextResponse.redirect(new URL('/login?error=google_not_configured', request.url))
  }
  
  const googleRedirectUri = oauthCallbackUrl(request, 'google')
  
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
