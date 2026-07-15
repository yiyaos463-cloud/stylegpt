// 服务器端验证码系统
// 使用JSON文件存储验证码，支持服务器端API调用

import fs from 'fs'
import path from 'path'

interface VerificationCode {
  code: string
  email: string
  expiresAt: number // Unix timestamp in milliseconds
  createdAt: number
}

// 数据库文件路径
const DB_DIR = path.join(process.cwd(), '.data')
const VERIFICATION_FILE = path.join(DB_DIR, 'verification.json')

// 确保数据目录存在
function ensureDbDir(): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true })
  }
}

// 读取验证码数据
function readVerificationCodes(): VerificationCode[] {
  ensureDbDir()
  
  try {
    if (!fs.existsSync(VERIFICATION_FILE)) {
      writeVerificationCodes([])
      return []
    }
    
    const data = fs.readFileSync(VERIFICATION_FILE, 'utf8')
    return JSON.parse(data)
  } catch (error) {
    console.error('读取验证码数据失败:', error)
    return []
  }
}

// 写入验证码数据
function writeVerificationCodes(codes: VerificationCode[]): void {
  ensureDbDir()
  
  try {
    fs.writeFileSync(VERIFICATION_FILE, JSON.stringify(codes, null, 2), 'utf8')
  } catch (error) {
    console.error('写入验证码数据失败:', error)
  }
}

// 清理过期的验证码
function cleanupExpiredCodes(): VerificationCode[] {
  const codes = readVerificationCodes()
  const now = Date.now()
  const validCodes = codes.filter(code => code.expiresAt > now)
  
  if (validCodes.length !== codes.length) {
    writeVerificationCodes(validCodes)
  }
  
  return validCodes
}

// 添加验证码
export function addServerVerificationCode(email: string, code: string, expiresInMinutes: number = 10): void {
  const codes = cleanupExpiredCodes()
  
  // 移除同一邮箱的旧验证码
  const filteredCodes = codes.filter(c => c.email !== email)
  
  const newCode: VerificationCode = {
    code,
    email,
    expiresAt: Date.now() + expiresInMinutes * 60 * 1000,
    createdAt: Date.now()
  }
  
  filteredCodes.push(newCode)
  writeVerificationCodes(filteredCodes)
  
  console.log(`✅ 服务器验证码已添加: ${email} -> ${code} (${expiresInMinutes}分钟有效)`)
}

// 验证验证码
export function verifyServerCode(email: string, code: string): boolean {
  const codes = cleanupExpiredCodes()
  const now = Date.now()
  
  const matchingCode = codes.find(c => 
    c.email === email && 
    c.code === code && 
    c.expiresAt > now
  )
  
  if (matchingCode) {
    console.log(`✅ 服务器验证码验证成功: ${email}`)
    
    // 验证成功后删除验证码（一次性使用）
    const remainingCodes = codes.filter(c => 
      !(c.email === email && c.code === code)
    )
    writeVerificationCodes(remainingCodes)
    
    return true
  }
  
  console.log(`❌ 服务器验证码验证失败: ${email}, 输入: ${code}`)
  
  // 调试：打印当前所有验证码
  if (codes.length > 0) {
    console.log('当前有效验证码:')
    codes.forEach(c => {
      console.log(`  ${c.email}: ${c.code} (过期时间: ${new Date(c.expiresAt).toLocaleString()})`)
    })
  }
  
  return false
}

// 获取验证码状态
export function getServerVerificationCodes(): VerificationCode[] {
  return cleanupExpiredCodes()
}

// 打印验证码状态
export function printServerVerificationStatus(): void {
  const codes = cleanupExpiredCodes()
  const now = Date.now()
  
  console.log('📊 服务器验证码状态:')
  console.log(`有效验证码数: ${codes.length}`)
  
  codes.forEach(code => {
    const expiresIn = Math.max(0, Math.floor((code.expiresAt - now) / 1000 / 60))
    console.log(`  - ${code.email}: ${code.code} (${expiresIn}分钟后过期)`)
  })
}

// 清理所有验证码（用于测试）
export function clearAllServerVerificationCodes(): void {
  writeVerificationCodes([])
  console.log('✅ 所有服务器验证码已清除')
}