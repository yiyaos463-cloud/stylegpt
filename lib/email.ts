import { Resend } from 'resend'

// 初始化Resend客户端
const resend = new Resend(process.env.RESEND_API_KEY)

export interface EmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

// 检查是否是有效的邮箱格式
function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

export async function sendEmail(options: EmailOptions): Promise<{ success: boolean; message?: string; previewUrl?: string }> {
  try {
    // 验证邮箱格式
    if (!isValidEmail(options.to)) {
      console.log(`❌ 无效的邮箱格式: ${options.to}`)
      return {
        success: false,
        message: '邮箱格式不正确'
      }
    }
    
    // 始终尝试发送真实邮件
    console.log(`📧 准备发送邮件到: ${options.to}`)
    
    // 检查是否配置了有效的Resend API密钥
    const hasValidResendKey = process.env.RESEND_API_KEY && 
                              process.env.RESEND_API_KEY !== 're_123456789' &&
                              process.env.RESEND_API_KEY.startsWith('re_')
    
    if (!hasValidResendKey) {
      console.log(`⚠️  Resend API密钥无效或未配置`)
      
      // 开发环境下使用模拟发送
      if (process.env.NODE_ENV === 'development') {
        const mockResult = await sendMockEmail(options)
        return {
          success: mockResult.success,
          message: `[开发模式] ${mockResult.message}`
        }
      }
      
      return {
        success: false,
        message: '邮件服务未配置，请联系管理员'
      }
    }
    
    // 尝试使用Resend发送真实邮件
    const resendResult = await sendWithResend(options)
    
    if (resendResult.success) {
      return {
        success: true,
        message: resendResult.message || '验证码已发送到您的邮箱，请查收'
      }
    }
    
    // Resend发送失败，根据环境决定下一步
    if (process.env.NODE_ENV === 'development') {
      console.log(`🔄 Resend发送失败，回退到模拟发送`)
      const mockResult = await sendMockEmail(options)
      return {
        success: mockResult.success,
        message: `[测试模式] ${mockResult.message}`
      }
    }
    
    // 生产环境返回具体错误
    return {
      success: false,
      message: resendResult.message || '邮件发送失败，请稍后重试'
    }
    
  } catch (error) {
    console.error('发送邮件时出错:', error)
    
    // 开发环境回退到模拟发送
    if (process.env.NODE_ENV === 'development') {
      const mockResult = await sendMockEmail(options)
      return {
        success: mockResult.success,
        message: `[错误回退] ${mockResult.message}`
      }
    }
    
    return {
      success: false,
      message: error instanceof Error ? error.message : '发送邮件时发生未知错误'
    }
  }
}

// 模拟邮件发送（用于开发和测试）
async function sendMockEmail(options: EmailOptions): Promise<{ success: boolean; message?: string; previewUrl?: string }> {
  console.log(`📧 [模拟邮件] 收件人: ${options.to}`)
  console.log(`📧 [模拟邮件] 主题: ${options.subject}`)
  console.log(`📧 [模拟邮件] 内容预览: ${options.text || options.html.substring(0, 200)}...`)
  
  // 模拟延迟
  await new Promise(resolve => setTimeout(resolve, 1000))
  
  return {
    success: true,
    message: `[开发模式] 验证码已发送到 ${options.to}（请在控制台查看）`
  }
}

// 尝试使用Resend发送真实邮件（带重试机制）
async function sendWithResend(options: EmailOptions): Promise<{ success: boolean; message?: string; data?: any }> {
  const resend = new Resend(process.env.RESEND_API_KEY!)
  // Resend and SMTP may use different sender identities. In particular, a QQ
  // SMTP address cannot be used as a Resend sender because qq.com is not a
  // domain owned and verified by this application.
  const configuredFrom = process.env.RESEND_FROM?.trim()
    || process.env.EMAIL_FROM?.trim()
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || 'StyleGPT'
  const from = configuredFrom
    ? (configuredFrom.includes('<') ? configuredFrom : `${fromName} <${configuredFrom}>`)
    : 'StyleGPT <onboarding@resend.dev>'
  
  // 重试3次
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`📧 [Resend尝试 ${attempt}/3] 发送到: ${options.to}`)
      
      const { data, error } = await resend.emails.send({
        from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text || options.html.replace(/<[^>]*>/g, '')
      })
      
      if (error) {
        console.error(`[尝试 ${attempt}] Resend错误:`, error)
        
        // 如果是域名验证问题，立即失败
        if (error.message?.includes('domain not verified') || 
            error.message?.includes('not allowed') ||
            error.message?.includes('unauthorized')) {
          throw new Error(`Resend配置问题: ${error.message}`)
        }
        
        // 如果是临时错误，重试
        if (attempt < 3) {
          await new Promise(resolve => setTimeout(resolve, 1000 * attempt)) // 指数退避
          continue
        }
        
        throw error
      }
      
      console.log(`✅ [Resend成功] 邮件ID: ${data?.id}`)
      return {
        success: true,
        message: '验证码已发送到您的邮箱，请查收',
        data
      }
      
    } catch (error) {
      console.error(`[尝试 ${attempt}] 发送失败:`, error)
      
      if (attempt === 3) {
        return {
          success: false,
          message: `邮件发送失败: ${error instanceof Error ? error.message : '未知错误'}`
        }
      }
    }
  }
  
  return {
    success: false,
    message: '邮件发送失败，请稍后重试'
  }
}

// 发送验证码邮件的专用函数
export async function sendVerificationCodeEmail(email: string, code: string): Promise<{ success: boolean; message?: string; previewUrl?: string }> {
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
  
  return sendEmail({
    to: email,
    subject: 'StyleGPT 邮箱验证码',
    html,
    text
  })
}
