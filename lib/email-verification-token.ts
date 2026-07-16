import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'

interface VerificationPayload {
  email: string
  code: string
  expiresAt: number
}

function signingSecret(): string {
  const secret = process.env.EMAIL_VERIFICATION_SECRET
    || process.env.GOOGLE_CLIENT_SECRET
    || process.env.GITHUB_CLIENT_SECRET

  if (!secret) {
    throw new Error('EMAIL_VERIFICATION_SECRET is not configured')
  }
  return secret
}

function signature(payload: string): string {
  return createHmac('sha256', signingSecret()).update(payload).digest('base64url')
}

export function createEmailVerificationToken(email: string, code: string, maxAgeSeconds = 600): string {
  const payload = Buffer.from(JSON.stringify({
    email: email.trim().toLowerCase(),
    code,
    expiresAt: Date.now() + maxAgeSeconds * 1000,
  } satisfies VerificationPayload)).toString('base64url')

  return `${payload}.${signature(payload)}`
}

export function verifyEmailVerificationToken(token: string | undefined, email: string, code: string): boolean {
  if (!token) return false
  try {
    const [payload, suppliedSignature] = token.split('.')
    if (!payload || !suppliedSignature) return false
    const expectedSignature = signature(payload)
    const left = Buffer.from(suppliedSignature)
    const right = Buffer.from(expectedSignature)
    if (left.length !== right.length || !timingSafeEqual(left, right)) return false

    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as VerificationPayload
    return value.email === email.trim().toLowerCase()
      && value.code === code
      && value.expiresAt > Date.now()
  } catch {
    return false
  }
}
