import { NextRequest, NextResponse } from 'next/server'
import { oauthCallbackUrl, oauthReturnOrigin } from '@/lib/oauth-urls'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const redirectUri = oauthReturnOrigin(request, searchParams.get('redirect_uri'))
  
  const githubClientId = process.env.GITHUB_CLIENT_ID
  
  if (!githubClientId || githubClientId === 'your_github_client_id_here') {
    return NextResponse.redirect(new URL('/login?error=github_not_configured', request.url))
  }
  
  const githubRedirectUri = oauthCallbackUrl(request, 'github')
  
  console.log('GitHub OAuth启动:', {
    clientId: githubClientId ? '已设置' : '未设置',
    redirectUri: githubRedirectUri,
    state: redirectUri
  })
  
  // GitHub OAuth 授权端点
  const authUrl = new URL('https://github.com/login/oauth/authorize')
  authUrl.searchParams.set('client_id', githubClientId)
  authUrl.searchParams.set('redirect_uri', githubRedirectUri)
  authUrl.searchParams.set('scope', 'user:email')
  authUrl.searchParams.set('state', redirectUri)
  
  return NextResponse.redirect(authUrl.toString())
}
