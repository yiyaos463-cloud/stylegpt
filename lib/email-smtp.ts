// SMTP邮件发送备选方案
// 使用Gmail、QQ邮箱等SMTP服务发送真实邮件

import nodemailer from 'nodemailer'

export interface SMTPConfig {
  host: string
  port: number
  secure: boolean
  auth: {
    user: string
    pass: string
  }
  from: string
  fromName: string
}

export interface EmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

// 默认SMTP配置（使用Gmail示例）
const DEFAULT_SMTP_CONFIG: SMTPConfig = {
  host: 'smtp.gmail.com',
  port: 587,
  secure: false, // true for 465, false for other ports
  auth: {
    user: '', // 您的Gmail邮箱
    pass: ''  // 您的Gmail应用密码
  },
  from: '',
  fromName: 'StyleGPT'
}

// 获取SMTP配置
function getSMTPConfig(): SMTPConfig | null {
  // 从环境变量读取配置
  const host = process.env.SMTP_HOST
  const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 587
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASSWORD
  const from = process.env.EMAIL_FROM || user
  const fromName = process.env.EMAIL_FROM_NAME || 'StyleGPT'
  
  if (!host || !user || !pass) {
    console.log('⚠️  SMTP配置不完整，请检查环境变量')
    return null
  }
  
  // 读取secure配置，如果未设置则根据端口判断
  const secure = process.env.SMTP_SECURE === 'true' || port === 465
  
  return {
    host,
    port,
    secure,
    auth: { user, pass },
    from: from!,
    fromName
  }
}

// 使用SMTP发送邮件
export async function sendEmailViaSMTP(options: EmailOptions): Promise<{ success: boolean; message?: string }> {
  try {
    const config = getSMTPConfig()
    if (!config) {
      return {
        success: false,
        message: 'SMTP配置未完成'
      }
    }
    
    console.log(`📧 [SMTP] 准备发送邮件到: ${options.to}`)
    
    // 创建transporter
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth,
      // Gmail需要额外配置
      ...(config.host.includes('gmail.com') && {
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: config.auth.user,
          clientId: process.env.GMAIL_CLIENT_ID,
          clientSecret: process.env.GMAIL_CLIENT_SECRET,
          refreshToken: process.env.GMAIL_REFRESH_TOKEN,
          accessToken: process.env.GMAIL_ACCESS_TOKEN
        }
      })
    })
    
    // 验证连接
    await transporter.verify()
    console.log(`✅ [SMTP] 服务器连接成功: ${config.host}`)
    
    // 发送邮件
    const mailOptions = {
      from: `"${config.fromName}" <${config.from}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text || options.html.replace(/<[^>]*>/g, '')
    }
    
    const info = await transporter.sendMail(mailOptions)
    
    console.log(`✅ [SMTP] 邮件发送成功! 消息ID: ${info.messageId}`)
    
    return {
      success: true,
      message: '验证码已发送到您的邮箱，请查收'
    }
    
  } catch (error) {
    console.error('❌ [SMTP] 邮件发送失败:', error)
    
    // 提供友好的错误信息
    let errorMessage = '邮件发送失败'
    
    if (error instanceof Error) {
      if (error.message.includes('Invalid login')) {
        errorMessage = 'SMTP登录失败，请检查邮箱和密码'
      } else if (error.message.includes('Connection refused')) {
        errorMessage = '无法连接到SMTP服务器'
      } else if (error.message.includes('Authentication failed')) {
        errorMessage = '邮箱认证失败'
      } else {
        errorMessage = `邮件发送失败: ${error.message}`
      }
    }
    
    return {
      success: false,
      message: errorMessage
    }
  }
}

// 发送验证码邮件的专用函数
export async function sendVerificationCodeViaSMTP(email: string, code: string): Promise<{ success: boolean; message?: string }> {
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>StyleGPT 验证码</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { text-align: center; margin-bottom: 30px; }
          .logo { color: #FF6F61; font-weight: bold; font-size: 24px; }
          .code { 
            font-size: 32px; 
            font-weight: bold; 
            letter-spacing: 10px;
            color: #FF6F61;
            text-align: center;
            margin: 30px 0;
            padding: 20px;
            background: #f8f9fa;
            border-radius: 10px;
            border: 2px dashed #dee2e6;
          }
          .footer { 
            margin-top: 40px; 
            padding-top: 20px; 
            border-top: 1px solid #dee2e6; 
            color: #6c757d; 
            font-size: 12px;
            text-align: center;
          }
          .warning { 
            background: #fff3cd; 
            border: 1px solid #ffeaa7; 
            padding: 15px; 
            border-radius: 5px; 
            margin: 20px 0;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1 class="logo">Style<span style="color: #00796B;">GPT</span></h1>
            <p>智能文档排版系统</p>
          </div>
          
          <h2>邮箱验证码</h2>
          <p>您正在注册 StyleGPT 账户，请使用以下验证码完成注册：</p>
          
          <div class="code">${code}</div>
          
          <div class="warning">
            <strong>重要提示：</strong>
            <ul>
              <li>此验证码将在 10 分钟后失效</li>
              <li>请勿将此验证码分享给他人</li>
              <li>如果您没有请求此验证码，请忽略此邮件</li>
            </ul>
          </div>
          
          <p>如果您有任何问题，请回复此邮件或联系我们的支持团队。</p>
          
          <div class="footer">
            <p>© 2026 StyleGPT. 保留所有权利。</p>
            <p>智能文档排版，让格式不再困扰您的创作</p>
          </div>
        </div>
      </body>
    </html>
  `
  
  const text = `您的 StyleGPT 验证码是: ${code}。此验证码将在 10 分钟后失效。如果您没有请求此验证码，请忽略此邮件。`
  
  return sendEmailViaSMTP({
    to: email,
    subject: 'StyleGPT 邮箱验证码',
    html,
    text
  })
}

// 测试SMTP配置
export async function testSMTPConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const config = getSMTPConfig()
    if (!config) {
      return {
        success: false,
        message: 'SMTP配置未完成，请检查环境变量'
      }
    }
    
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth
    })
    
    await transporter.verify()
    
    return {
      success: true,
      message: `SMTP连接成功: ${config.host}:${config.port}`
    }
    
  } catch (error) {
    return {
      success: false,
      message: `SMTP连接失败: ${error instanceof Error ? error.message : '未知错误'}`
    }
  }
}