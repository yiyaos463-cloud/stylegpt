// 服务器端数据库系统
// 使用JSON文件存储用户数据，支持服务器端API调用

import fs from 'fs'
import path from 'path'

export interface UserData {
  id: string
  email: string
  password?: string // 仅用于邮箱登录的用户
  name?: string
  verified: boolean
  oauthProvider?: 'google' | 'github'
  createdAt: string
  lastLoginAt?: string
}

export interface HistoryRecord {
  id: string
  userId: string
  title: string
  description: string
  content?: string
  format: string
  status: 'completed' | 'processing' | 'failed'
  fileType: string
  duration: string
  createdAt: string
  completedAt?: string
  canDownload: boolean
  icon: string
}

// 数据库文件路径
const DB_DIR = path.join(process.cwd(), '.data')
const USERS_FILE = path.join(DB_DIR, 'users.json')
const HISTORY_FILE = path.join(DB_DIR, 'history.json')

// 确保数据目录存在
function ensureDbDir(): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true })
  }
}

// 读取用户数据
export function readUsers(): Record<string, UserData> {
  ensureDbDir()
  
  try {
    if (!fs.existsSync(USERS_FILE)) {
      // 创建默认用户数据
      const defaultUsers: Record<string, UserData> = {
        'yiyaos463@gmail.com': {
          id: 'user_' + Date.now() + '_default_1',
          email: 'yiyaos463@gmail.com',
          password: '123456',
          name: 'Yiyaos',
          verified: true,
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString()
        },
        'test_outlook@outlook.com': {
          id: 'user_' + Date.now() + '_default_2',
          email: 'test_outlook@outlook.com',
          password: '123456',
          name: 'Test Outlook',
          verified: true,
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString()
        }
      }
      writeUsers(defaultUsers)
      return defaultUsers
    }
    
    const data = fs.readFileSync(USERS_FILE, 'utf8')
    return JSON.parse(data)
  } catch (error) {
    console.error('读取用户数据失败:', error)
    return {}
  }
}

// 写入用户数据
export function writeUsers(users: Record<string, UserData>): void {
  ensureDbDir()
  
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8')
  } catch (error) {
    console.error('写入用户数据失败:', error)
  }
}

// 服务器端获取用户
export function getServerUser(email: string): UserData | null {
  const users = readUsers()
  return users[email] || null
}

// 服务器端保存用户
export function saveServerUser(user: UserData): void {
  const users = readUsers()
  users[user.email] = user
  writeUsers(users)
}

// 服务器端验证密码
export function verifyServerPassword(email: string, password: string): boolean {
  const user = getServerUser(email)
  return user?.password === password
}

// 服务器端获取所有用户
export function getAllServerUsers(): Record<string, UserData> {
  return readUsers()
}

// 服务器端删除用户
export function deleteServerUser(email: string): void {
  const users = readUsers()
  delete users[email]
  writeUsers(users)
}

// 服务器端创建用户
export function createServerUser(email: string, password?: string, name?: string): UserData {
  const user: UserData = {
    id: `user_${Date.now()}`,
    email,
    password,
    name: name || email.split('@')[0],
    verified: false,
    createdAt: new Date().toISOString()
  }
  
  saveServerUser(user)
  return user
}

// 服务器端获取当前用户（基于email）
export function getServerCurrentUser(email: string): UserData | null {
  return getServerUser(email)
}

// 服务器端设置最后登录时间
export function setServerLastLogin(email: string): void {
  const user = getServerUser(email)
  if (user) {
    user.lastLoginAt = new Date().toISOString()
    saveServerUser(user)
  }
}

// 打印数据库状态
export function printServerDbStatus(): void {
  console.log('📊 服务器数据库状态:')
  
  const users = readUsers()
  console.log(`用户数: ${Object.keys(users).length}`)
  Object.keys(users).forEach(email => {
    console.log(`  - ${email}: ${users[email].name} (${users[email].verified ? '已验证' : '未验证'})`)
  })
}

// 初始化数据库
export function initializeServerDatabase(): void {
  ensureDbDir()
  readUsers() // 触发创建默认数据
  console.log('✅ 服务器数据库已初始化')
}