import { NextRequest, NextResponse } from 'next/server'
import { sendVerificationCodeEmail } from '@/lib/email-service'
import { createEmailVerificationToken } from '@/lib/email-verification-token'

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json()

    if (!email) {
      return NextResponse.json(
        { error: '邮箱是必填项' },
        { status: 400 }
      )
    }

    // 验证邮箱格式
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: '邮箱格式不正确' },
        { status: 400 }
      )
    }

    // 生成6位验证码
    const code = Math.floor(100000 + Math.random() * 900000).toString()
    
    // 发送验证码邮件
    const sendResult = await sendVerificationCodeEmail(email, code)

    if (!sendResult.success) {
      return NextResponse.json(
        { error: sendResult.message || '邮件发送服务暂时不可用，请稍后重试' },
        { status: 503 },
      )
    }

    const response = NextResponse.json({
      success: true,
      message: sendResult.message,
      code: process.env.NODE_ENV === 'development' ? code : undefined,
      expiresIn: 600, // 10分钟，单位秒
      emailSent: true,
      emailMessage: sendResult.message
    })
    response.cookies.set('stylegpt_email_verification', createEmailVerificationToken(email, code), {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https',
      path: '/',
      maxAge: 600,
    })
    return response

  } catch (error) {
    console.error('发送验证码时出错:', error)
    return NextResponse.json(
      { error: '验证码发送失败，请稍后重试' },
      { status: 500 },
    )
  }
}
