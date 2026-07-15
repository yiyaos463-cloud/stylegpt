// 用户数据库管理系统
// 提供用户账号和历史记录的持久化存储

export interface UserData {
  id: string
  email: string
  password?: string // 仅用于邮箱登录的用户
  name?: string
  picture?: string
  verified: boolean
  oauthProvider?: 'google' | 'github'
  oauthId?: string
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
  documentId?: string
  fileName?: string
}

// 数据库键名
const DB_KEYS = {
  USERS: 'stylegpt_users',
  HISTORY: 'stylegpt_history',
  CURRENT_USER: 'stylegpt_current_user'
}

// 获取数据库中的所有用户
export function getAllUsers(): Record<string, UserData> {
  if (typeof window === 'undefined') return {}
  
  try {
    const usersJson = localStorage.getItem(DB_KEYS.USERS)
    return usersJson ? JSON.parse(usersJson) : {}
  } catch (error) {
    console.error('获取用户数据失败:', error)
    return {}
  }
}

// 保存所有用户
export function saveAllUsers(users: Record<string, UserData>): void {
  if (typeof window === 'undefined') return
  
  try {
    localStorage.setItem(DB_KEYS.USERS, JSON.stringify(users))
  } catch (error) {
    console.error('保存用户数据失败:', error)
  }
}

// 获取用户
export function getUser(email: string): UserData | null {
  const users = getAllUsers()
  return users[email] || null
}

// 保存用户
export function saveUser(user: UserData): void {
  const users = getAllUsers()
  users[user.email] = user
  saveAllUsers(users)
}

// 删除用户
export function deleteUser(email: string): void {
  const users = getAllUsers()
  delete users[email]
  saveAllUsers(users)
  
  // 如果删除的是当前用户，清除当前用户状态
  const currentUser = getCurrentUser()
  if (currentUser && currentUser.email === email) {
    clearCurrentUser()
  }
}

// 验证用户密码
export function verifyPassword(email: string, password: string): boolean {
  const user = getUser(email)
  return user?.password === password
}

// 获取当前登录用户
export function getCurrentUser(): UserData | null {
  if (typeof window === 'undefined') return null
  
  try {
    const userJson = localStorage.getItem(DB_KEYS.CURRENT_USER)
    return userJson ? JSON.parse(userJson) : null
  } catch (error) {
    console.error('获取当前用户失败:', error)
    return null
  }
}

// 设置当前用户
export function setCurrentUser(user: UserData): void {
  if (typeof window === 'undefined') return
  
  try {
    // 更新最后登录时间
    user.lastLoginAt = new Date().toISOString()
    
    // 保存到用户数据库
    saveUser(user)
    
    // 设置为当前用户
    localStorage.setItem(DB_KEYS.CURRENT_USER, JSON.stringify(user))
    
    // 同时设置兼容性的localStorage项
    localStorage.setItem('user_email', user.email)
    localStorage.setItem('user_authenticated', 'true')
    localStorage.setItem('user_info', JSON.stringify(user))
    
    if (user.oauthProvider) {
      localStorage.setItem('oauth_provider', user.oauthProvider)
    }
  } catch (error) {
    console.error('设置当前用户失败:', error)
  }
}

// 清除当前用户
export function clearCurrentUser(): void {
  if (typeof window === 'undefined') return
  
  try {
    localStorage.removeItem(DB_KEYS.CURRENT_USER)
    
    // 同时清除兼容性的localStorage项
    localStorage.removeItem('user_email')
    localStorage.removeItem('user_authenticated')
    localStorage.removeItem('user_info')
    localStorage.removeItem('oauth_provider')
    localStorage.removeItem('auth_token')
  } catch (error) {
    console.error('清除当前用户失败:', error)
  }
}

// 获取用户的历史记录
export function getUserHistory(userId: string): HistoryRecord[] {
  if (typeof window === 'undefined') return []
  
  try {
    const historyJson = localStorage.getItem(DB_KEYS.HISTORY)
    const allHistory: HistoryRecord[] = historyJson ? JSON.parse(historyJson) : []
    
    // 过滤出当前用户的历史记录
    return allHistory.filter(record => record.userId === userId)
  } catch (error) {
    console.error('获取用户历史记录失败:', error)
    return []
  }
}

// 保存历史记录
export function saveHistoryRecord(record: HistoryRecord): void {
  if (typeof window === 'undefined') return
  
  try {
    const historyJson = localStorage.getItem(DB_KEYS.HISTORY)
    const allHistory: HistoryRecord[] = historyJson ? JSON.parse(historyJson) : []
    
    // 检查是否已存在相同ID的记录
    const existingIndex = allHistory.findIndex(r => r.id === record.id)
    if (existingIndex >= 0) {
      allHistory[existingIndex] = record
    } else {
      allHistory.push(record)
    }
    
    localStorage.setItem(DB_KEYS.HISTORY, JSON.stringify(allHistory))
  } catch (error) {
    console.error('保存历史记录失败:', error)
  }
}

// 删除历史记录
export function deleteHistoryRecord(recordId: string): void {
  if (typeof window === 'undefined') return
  
  try {
    const historyJson = localStorage.getItem(DB_KEYS.HISTORY)
    const allHistory: HistoryRecord[] = historyJson ? JSON.parse(historyJson) : []
    
    const filteredHistory = allHistory.filter(record => record.id !== recordId)
    localStorage.setItem(DB_KEYS.HISTORY, JSON.stringify(filteredHistory))
  } catch (error) {
    console.error('删除历史记录失败:', error)
  }
}

// 创建新用户
export function createUser(email: string, password?: string, name?: string): UserData {
  const user: UserData = {
    id: `user_${Date.now()}`,
    email,
    password,
    name: name || email.split('@')[0],
    verified: false,
    createdAt: new Date().toISOString()
  }
  
  saveUser(user)
  return user
}

// 创建示例历史记录（用于测试）
export function createSampleHistory(userId: string): HistoryRecord[] {
  const sampleRecords: HistoryRecord[] = [
    {
      id: `hist_${Date.now()}_1`,
      userId,
      title: "学术论文格式排版",
      description: "IEEE会议论文格式要求",
      format: "学术论文",
      status: "completed",
      fileType: "Word文档",
      duration: "3分钟",
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(), // 3天前
      completedAt: new Date(Date.now() - 86400000 * 3 + 180000).toISOString(), // 3分钟后
      canDownload: true,
      icon: "📚"
    },
    {
      id: `hist_${Date.now()}_2`,
      userId,
      title: "商务报告模板应用",
      description: "季度财务报告格式优化",
      format: "商务报告",
      status: "completed",
      fileType: "PDF转Word",
      duration: "2分钟",
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(), // 2天前
      completedAt: new Date(Date.now() - 86400000 * 2 + 120000).toISOString(), // 2分钟后
      canDownload: true,
      icon: "📊"
    },
    {
      id: `hist_${Date.now()}_3`,
      userId,
      title: "个人简历美化",
      description: "求职简历专业排版",
      format: "个人简历",
      status: "completed",
      fileType: "Word文档",
      duration: "5分钟",
      createdAt: new Date(Date.now() - 86400000).toISOString(), // 1天前
      completedAt: new Date(Date.now() - 86400000 + 300000).toISOString(), // 5分钟后
      canDownload: true,
      icon: "👔"
    }
  ]
  
  sampleRecords.forEach(record => saveHistoryRecord(record))
  return sampleRecords
}

// 打印数据库状态（用于调试）
export function printDatabaseStatus(): void {
  console.log('📊 数据库状态:')
  
  const users = getAllUsers()
  console.log(`用户数: ${Object.keys(users).length}`)
  Object.keys(users).forEach(email => {
    console.log(`  - ${email}: ${users[email].name} (${users[email].id})`)
  })
  
  const currentUser = getCurrentUser()
  console.log(`当前用户: ${currentUser ? currentUser.email : '未登录'}`)
  
  const historyJson = localStorage.getItem(DB_KEYS.HISTORY)
  const allHistory: HistoryRecord[] = historyJson ? JSON.parse(historyJson) : []
  console.log(`历史记录总数: ${allHistory.length}`)
  
  if (currentUser) {
    const userHistory = getUserHistory(currentUser.id)
    console.log(`当前用户历史记录数: ${userHistory.length}`)
  }
}
