import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import type { UserData } from './user-database'

type OAuthProvider = 'google' | 'github'

/**
 * Carries the complete OAuth profile across the final browser redirect. A
 * response header cannot be read after navigation, so use a short-lived,
 * same-site cookie and let the success page commit it to the normal client
 * session store.
 */
export function createOAuthSuccessResponse(
  request: NextRequest,
  state: string,
  provider: OAuthProvider,
  user: UserData,
): NextResponse {
  const loadingUrl = new URL('/oauth-loading', request.url)
  loadingUrl.searchParams.set('provider', provider)
  loadingUrl.searchParams.set('state', state || '/')
  loadingUrl.searchParams.set('success', 'true')

  const response = NextResponse.redirect(loadingUrl)
  const cookieOptions = {
    path: '/',
    httpOnly: false,
    sameSite: 'lax' as const,
    secure: request.nextUrl.protocol === 'https:',
    maxAge: 10 * 60,
  }
  response.cookies.set('user_email', user.email, cookieOptions)
  response.cookies.set('user_authenticated', 'true', cookieOptions)
  response.cookies.set('oauth_provider', provider, cookieOptions)
  response.cookies.set('oauth_user', Buffer.from(JSON.stringify(user), 'utf8').toString('base64url'), cookieOptions)
  return response
}
