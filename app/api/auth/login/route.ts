import { NextRequest, NextResponse } from 'next/server'
import { getServerUser, verifyServerPassword, setServerLastLogin, printServerDbStatus } from '@/lib/server-database'

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json()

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

    // 检查用户是否存在
    const user = getServerUser(email)
    if (!user) {
      console.log('用户不存在:', email)
      return NextResponse.json(
        { error: '邮箱或密码不正确' },
        { status: 401 }
      )
    }

    // 验证密码
    console.log('密码验证:', {
      email,
      inputPasswordLength: password.length,
      storedPasswordLength: user.password?.length,
      input: password.substring(0, 3) + '***',
      stored: user.password ? user.password.substring(0, 3) + '***' : 'undefined'
    })
    
    if (!verifyServerPassword(email, password)) {
      return NextResponse.json(
        { error: '邮箱或密码不正确' },
        { status: 401 }
      )
    }

    // 检查账户是否已验证
    if (!user.verified) {
      return NextResponse.json(
        { error: '账户未验证，请先验证您的邮箱' },
        { status: 403 }
      )
    }

    console.log('用户登录成功:', email)
    setServerLastLogin(email)
    printServerDbStatus()

    // 创建模拟的JWT token
    const token = 'mock-token-' + Date.now()
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000 // 7天

    return NextResponse.json({
      success: true,
      message: '登录成功',
      user: {
        id: user.id,
        email: user.email,
        verified: user.verified
      },
      token,
      expiresAt
    })

  } catch (error) {
    console.error('登录时出错:', error)
    return NextResponse.json(
      { 
        error: '登录时出错',
        details: error instanceof Error ? error.message : '未知错误'
      },
      { status: 500 }
    )
  }
}