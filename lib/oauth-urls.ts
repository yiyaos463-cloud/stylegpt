import 'server-only'

import type { NextRequest } from 'next/server'

type OAuthProvider = 'google' | 'github'

function requestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedHost) {
    return `${forwardedProto || request.nextUrl.protocol.replace(':', '') || 'https'}://${forwardedHost}`
  }
  return request.nextUrl.origin
}

function isLocalhost(url: URL): boolean {
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1'
}

/**
 * Resolve the callback used both when starting OAuth and exchanging the code.
 * A copied local .env must never send production users back to their own PC.
 */
export function oauthCallbackUrl(request: NextRequest, provider: OAuthProvider): string {
  const variable = provider === 'google' ? process.env.GOOGLE_REDIRECT_URI : process.env.GITHUB_REDIRECT_URI
  const fallbackBase = process.env.APP_BASE_URL || process.env.NEXTAUTH_URL
  const configured = variable || (fallbackBase ? `${fallbackBase.replace(/\/$/, '')}/api/auth/callback/${provider}` : '')

  if (configured) {
    try {
      const url = new URL(configured)
      if (process.env.NODE_ENV !== 'production' || !isLocalhost(url)) return url.toString()
    } catch {
      // Invalid configuration falls through to the request's real origin.
    }
  }

  return `${requestOrigin(request)}/api/auth/callback/${provider}`
}

/** Only allow the post-login destination to return to this deployment. */
export function oauthReturnOrigin(request: NextRequest, candidate: string | null): string {
  const origin = requestOrigin(request)
  if (!candidate) return origin
  try {
    const url = new URL(candidate)
    return url.origin === origin ? url.origin : origin
  } catch {
    return origin
  }
}
