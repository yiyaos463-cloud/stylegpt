import { NextRequest, NextResponse } from 'next/server'
import { addServerVerificationCode, printServerVerificationStatus } from '@/lib/server-verification'
import { sendVerificationCodeEmail } from '@/lib/email-service'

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
    
    // 存储验证码
    addServerVerificationCode(email, code, 10)

    console.log(`为 ${email} 生成验证码: ${code}`)
    printServerVerificationStatus()

    // 发送验证码邮件
    const sendResult = await sendVerificationCodeEmail(email, code)

    // 始终在开发环境返回验证码
    const shouldReturnCode = process.env.NODE_ENV === 'development' || !sendResult.success
    
    return NextResponse.json({
      success: true, // 总是返回成功，因为验证码已生成
      message: sendResult.message,
      code: shouldReturnCode ? code : undefined,
      expiresIn: 600, // 10分钟，单位秒
      emailSent: sendResult.success,
      emailMessage: sendResult.message
    })

  } catch (error) {
    console.error('发送验证码时出错:', error)
    
    // 即使出错也生成验证码并返回
    const { email } = await request.json()
    const code = Math.floor(100000 + Math.random() * 900000).toString()
    addServerVerificationCode(email, code, 10)
    
    return NextResponse.json({
      success: true,
      message: '验证码已生成，但邮件发送失败。请在控制台查看验证码',
      code: code,
      expiresIn: 600,
      emailSent: false,
      emailMessage: '邮件发送失败，请在控制台查看验证码'
    })
  }
}