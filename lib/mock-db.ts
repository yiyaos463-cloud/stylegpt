// 模拟数据库，用于存储用户信息
// 这个文件在内存中维护用户数据，重启服务器会丢失

export interface UserData {
  id: string
  email: string
  password: string
  verified: boolean
  createdAt: string
  name?: string
  picture?: string
  oauthProvider?: 'google' | 'github'
  oauthId?: string
}

// 全局共享的用户数据库
export const users: Record<string, UserData> = {}

// 全局共享的验证码数据库
export const verificationCodes: Record<string, { code: string, expiresAt: number }> = {}

// 从localStorage初始化（如果在浏览器中）
if (typeof window !== 'undefined') {
  try {
    const storedUsers = localStorage.getItem('mock_users')
    if (storedUsers) {
      const parsedUsers = JSON.parse(storedUsers)
      Object.assign(users, parsedUsers)
    }
    
    const storedCodes = localStorage.getItem('mock_verification_codes')
    if (storedCodes) {
      const parsedCodes = JSON.parse(storedCodes)
      Object.assign(verificationCodes, parsedCodes)
    }
  } catch (error) {
    console.error('从localStorage初始化模拟数据库时出错:', error)
  }
}

// 保存到localStorage（如果在浏览器中）
export function saveToLocalStorage() {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('mock_users', JSON.stringify(users))
      localStorage.setItem('mock_verification_codes', JSON.stringify(verificationCodes))
    } catch (error) {
      console.error('保存到localStorage时出错:', error)
    }
  }
}

// 生成UUID（兼容Edge Runtime）
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  // 降级方案
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
}

// 添加新用户
export function addUser(userData: UserData) {
  users[userData.email] = userData
  saveToLocalStorage()
  return userData
}

// 获取用户
export function getUser(email: string): UserData | undefined {
  return users[email]
}

// 添加验证码
export function addVerificationCode(email: string, code: string, expiresInMinutes = 10) {
  verificationCodes[email] = {
    code,
    expiresAt: Date.now() + expiresInMinutes * 60 * 1000
  }
  saveToLocalStorage()
}

// 验证验证码
export function verifyCode(email: string, code: string): boolean {
  const storedCode = verificationCodes[email]
  if (!storedCode) return false
  
  const isValid = storedCode.code === code && storedCode.expiresAt > Date.now()
  
  if (isValid) {
    delete verificationCodes[email]
    saveToLocalStorage()
  }
  
  return isValid
}

// 打印数据库状态（用于调试）
export function printDbStatus() {
  console.log('📊 数据库状态:')
  console.log('用户:', Object.keys(users).map(email => ({
    email,
    id: users[email].id,
    hasPassword: !!users[email].password,
    verified: users[email].verified
  })))
  console.log('验证码:', Object.keys(verificationCodes).map(email => ({
    email,
    code: verificationCodes[email].code,
    expiresAt: new Date(verificationCodes[email].expiresAt).toLocaleString()
  })))
}