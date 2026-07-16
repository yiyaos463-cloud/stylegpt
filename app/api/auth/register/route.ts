import { NextRequest, NextResponse } from 'next/server'
import { getAllServerUsers, saveServerUser, createServerUser, printServerDbStatus } from '@/lib/server-database'
import { verifyEmailVerificationToken } from '@/lib/email-verification-token'

export async function POST(request: NextRequest) {
  try {
    const { email, password, verificationCode } = await request.json()

    if (!email || !password) {
      return NextResponse.json(
        { error: '邮箱和密码是必填项' },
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

    // 检查用户是否已存在
    const users = getAllServerUsers()
    if (users[email]) {
      return NextResponse.json(
        { error: '该邮箱已注册' },
        { status: 400 }
      )
    }

    // 验证密码强度（至少6位）
    if (password.length < 6) {
      return NextResponse.json(
        { error: '密码长度至少为6位' },
        { status: 400 }
      )
    }

    // 验证验证码（对于注册是必需的）
    if (!verificationCode) {
      return NextResponse.json(
        { error: '验证码是必填项' },
        { status: 400 }
      )
    }

    const verificationToken = request.cookies.get('stylegpt_email_verification')?.value
    if (!verifyEmailVerificationToken(verificationToken, email, verificationCode)) {
      console.log('验证码检查失败:', {
        email,
        inputCode: verificationCode
      })
      return NextResponse.json(
        { error: '验证码不正确或已过期' },
        { status: 400 }
      )
    }
    
    console.log('验证码验证成功')

    // 创建用户 - 使用明文密码
    const userData = createServerUser(email, password)
    userData.verified = true
    
    // 保存到数据库
    saveServerUser(userData)

    console.log('新用户注册:', {
      email,
      userId: userData.id,
      passwordLength: password.length
    })
    
    printServerDbStatus()

    // 创建模拟的JWT token
    const token = 'mock-token-' + Date.now() // 模拟token
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000 // 7天

    const response = NextResponse.json({
      success: true,
      message: '注册成功',
      user: {
        id: userData.id,
        email,
        verified: true
      },
      token,
      expiresAt
    })
    response.cookies.delete('stylegpt_email_verification')
    return response

  } catch (error) {
    console.error('注册时出错:', error)
    return NextResponse.json(
      { 
        error: '注册时出错',
        details: error instanceof Error ? error.message : '未知错误'
      },
      { status: 500 }
    )
  }
}
