// 综合邮件发送服务
// 自动选择最佳发送方式：Resend > SMTP > 模拟发送

import { sendEmail as sendWithResend, EmailOptions as ResendEmailOptions } from './email'
import { sendEmailViaSMTP, sendVerificationCodeViaSMTP, EmailOptions as SMTPEmailOptions, testSMTPConnection } from './email-smtp'

export interface EmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

// 检查Resend是否可用
async function checkResendAvailability(): Promise<boolean> {
  const hasValidResendKey = process.env.RESEND_API_KEY && 
                            process.env.RESEND_API_KEY !== 're_123456789' &&
                            process.env.RESEND_API_KEY.startsWith('re_')
  
  if (!hasValidResendKey) {
    console.log('📧 Resend: API密钥无效')
    return false
  }
  
  // 简单测试：检查API密钥格式
  console.log('📧 Resend: API密钥有效')
  return true
}

// 检查SMTP是否配置
function checkSMTPAvailability(): boolean {
  console.log('🔍 检查SMTP配置:')
  console.log('- SMTP_HOST:', process.env.SMTP_HOST)
  console.log('- SMTP_USER:', process.env.SMTP_USER ? `${process.env.SMTP_USER.substring(0, 5)}...` : '未设置')
  console.log('- SMTP_PASSWORD:', process.env.SMTP_PASSWORD ? '已设置' : '未设置')
  
  const hasSMTPConfig = process.env.SMTP_HOST && 
                        process.env.SMTP_USER && 
                        process.env.SMTP_PASSWORD
  
  if (!hasSMTPConfig) {
    console.log('❌ SMTP: 配置不完整')
    return false
  }
  
  console.log('✅ SMTP: 配置完整')
  return true
}

// 综合邮件发送
export async function sendEmail(options: EmailOptions): Promise<{ success: boolean; message: string; provider?: string }> {
  console.log(`📧 准备发送邮件到: ${options.to}`)
  
  // 检查邮箱格式
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(options.to)) {
    return {
      success: false,
      message: '邮箱格式不正确',
      provider: 'validation'
    }
  }
  
  // 判断邮箱类型：对于国内邮箱使用SMTP，对于国际邮箱尝试Resend优先
  const emailDomain = options.to.split('@')[1].toLowerCase()
  const chineseEmailDomains = ['qq.com', '163.com', '126.com', 'sina.com', 'sina.cn', 'sohu.com', 'yeah.net']
  const internationalEmailDomains = ['gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com']
  
  const isChineseEmail = chineseEmailDomains.some(domain => emailDomain.includes(domain))
  const isInternationalEmail = internationalEmailDomains.some(domain => emailDomain.includes(domain))
  
  console.log(`📧 邮箱类型: ${options.to} (${isChineseEmail ? '国内邮箱' : isInternationalEmail ? '国际邮箱' : '其他邮箱'})`)
  
  // 策略1: 对于国内邮箱（QQ、163等），优先使用SMTP
  if (isChineseEmail) {
    console.log(`📧 ${options.to} 是中文邮箱，优先使用SMTP`)
    
    // 首先尝试SMTP
    const smtpAvailable = checkSMTPAvailability()
    if (smtpAvailable) {
      console.log('📧 尝试使用SMTP发送...')
      const smtpResult = await sendEmailViaSMTP(options)
      
      if (smtpResult.success) {
        return {
          success: true,
          message: smtpResult.message || '验证码已发送到您的邮箱',
          provider: 'smtp'
        }
      }
      
      console.log(`📧 SMTP发送失败: ${smtpResult.message}`)
    }
    
    // 如果SMTP失败，尝试Resend
    const resendAvailable = await checkResendAvailability()
    if (resendAvailable) {
      console.log('📧 尝试使用Resend发送...')
      const resendResult = await sendWithResend(options)
      
      if (resendResult.success) {
        return {
          success: true,
          message: resendResult.message || '验证码已发送到您的邮箱',
          provider: 'resend'
        }
      }
      
      console.log(`📧 Resend发送失败: ${resendResult.message}`)
    }
  } 
  // 策略2: 对于国际邮箱，优先尝试Resend
  else if (isInternationalEmail) {
    console.log(`📧 ${options.to} 是国际邮箱，优先使用Resend`)
    
    const resendAvailable = await checkResendAvailability()
    if (resendAvailable) {
      console.log('📧 尝试使用Resend发送...')
      const resendResult = await sendWithResend(options)
      
      if (resendResult.success) {
        return {
          success: true,
          message: resendResult.message || '验证码已发送到您的邮箱',
          provider: 'resend'
        }
      }
      
      console.log(`📧 Resend发送失败: ${resendResult.message}`)
    }
    
    // 如果Resend失败，尝试SMTP
    const smtpAvailable = checkSMTPAvailability()
    if (smtpAvailable) {
      console.log('📧 尝试使用SMTP发送...')
      const smtpResult = await sendEmailViaSMTP(options)
      
      if (smtpResult.success) {
        return {
          success: true,
          message: smtpResult.message || '验证码已发送到您的邮箱',
          provider: 'smtp'
        }
      }
      
      console.log(`📧 SMTP发送失败: ${smtpResult.message}`)
    }
  } 
  // 策略3: 其他邮箱类型，按默认策略处理
  else {
    console.log(`📧 ${options.to} 是其他类型邮箱，使用混合策略`)
    
    // 先尝试Resend
    const resendAvailable = await checkResendAvailability()
    if (resendAvailable) {
      console.log('📧 尝试使用Resend发送...')
      const resendResult = await sendWithResend(options)
      
      if (resendResult.success) {
        return {
          success: true,
          message: resendResult.message || '验证码已发送到您的邮箱',
          provider: 'resend'
        }
      }
      
      console.log(`📧 Resend发送失败: ${resendResult.message}`)
    }
    
    // 再尝试SMTP
    const smtpAvailable = checkSMTPAvailability()
    if (smtpAvailable) {
      console.log('📧 尝试使用SMTP发送...')
      const smtpResult = await sendEmailViaSMTP(options)
      
      if (smtpResult.success) {
        return {
          success: true,
          message: smtpResult.message || '验证码已发送到您的邮箱',
          provider: 'smtp'
        }
      }
      
      console.log(`📧 SMTP发送失败: ${smtpResult.message}`)
    }
  }
  
  // 策略3: 开发环境使用模拟发送
  if (process.env.NODE_ENV === 'development' || process.env.USE_MOCK_EMAIL === 'true') {
    console.log('📧 所有方式失败，使用模拟发送...')
    
    // 在控制台显示验证码（用于调试）
    const codeMatch = options.html.match(/<div class="code">(\d+)<\/div>/)
    if (codeMatch) {
      console.log(`📧 [模拟] 验证码: ${codeMatch[1]}`)
    }
    
    return {
      success: true,
      message: `[开发模式] 验证码已生成，请在控制台查看`,
      provider: 'mock'
    }
  }
  
  // 所有方式都失败
  return {
    success: false,
    message: '邮件发送服务暂时不可用，请稍后重试',
    provider: 'none'
  }
}

// 发送验证码邮件的专用函数
export async function sendVerificationCodeEmail(email: string, code: string): Promise<{ success: boolean; message: string; provider?: string }> {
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

// 测试所有邮件服务
export async function testAllEmailServices(): Promise<{ 
  resend: { available: boolean; message: string }
  smtp: { available: boolean; message: string }
  overall: { status: string; recommendation: string }
}> {
  console.log('🔍 测试邮件服务...')
  
  const resendAvailable = await checkResendAvailability()
  const smtpTest = await testSMTPConnection()
  
  let recommendation = ''
  let status = ''
  
  if (resendAvailable) {
    status = '✅ Resend可用'
    recommendation = '建议使用Resend发送邮件'
  } else if (smtpTest.success) {
    status = '✅ SMTP可用'
    recommendation = '建议使用SMTP发送邮件'
  } else {
    status = '⚠️  邮件服务不可用'
    recommendation = '请配置Resend或SMTP服务'
  }
  
  return {
    resend: {
      available: resendAvailable,
      message: resendAvailable ? 'Resend服务正常' : 'Resend服务不可用'
    },
    smtp: {
      available: smtpTest.success,
      message: smtpTest.message
    },
    overall: {
      status,
      recommendation
    }
  }
}