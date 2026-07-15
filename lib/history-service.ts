// 历史记录服务
// 管理用户的历史记录

import { HistoryRecord, getUserHistory, saveHistoryRecord, deleteHistoryRecord, createSampleHistory } from "@/lib/user-database"

// 获取当前用户的历史记录
export function getCurrentUserHistory(): HistoryRecord[] {
  if (typeof window === 'undefined') return []
  
  try {
    // 从localStorage获取当前用户ID
    const userInfo = localStorage.getItem('user_info')
    const user = userInfo ? JSON.parse(userInfo) : null
    return sortHistoryByDate(getUserHistory(user?.id || 'guest'), 'newest')
  } catch (error) {
    console.error('获取当前用户历史记录失败:', error)
    return []
  }
}

export function getCurrentHistoryUserId(): string {
  if (typeof window === 'undefined') return 'guest'
  try {
    const userInfo = localStorage.getItem('user_info')
    return userInfo ? JSON.parse(userInfo).id || 'guest' : 'guest'
  } catch {
    return 'guest'
  }
}

// 添加历史记录
export function addHistoryRecord(record: Omit<HistoryRecord, 'id' | 'createdAt'>): HistoryRecord {
  const newRecord: HistoryRecord = {
    ...record,
    id: `hist_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    createdAt: new Date().toISOString()
  }
  
  saveHistoryRecord(newRecord)
  return newRecord
}

// 更新历史记录状态
export function updateHistoryRecordStatus(recordId: string, status: HistoryRecord['status'], completedAt?: string): boolean {
  try {
    const history = getCurrentUserHistory()
    const record = history.find(r => r.id === recordId)
    
    if (!record) return false
    
    record.status = status
    if (completedAt) {
      record.completedAt = completedAt
    }
    
    saveHistoryRecord(record)
    return true
  } catch (error) {
    console.error('更新历史记录状态失败:', error)
    return false
  }
}

// 删除历史记录
export function removeHistoryRecord(recordId: string): boolean {
  try {
    deleteHistoryRecord(recordId)
    return true
  } catch (error) {
    console.error('删除历史记录失败:', error)
    return false
  }
}

// 获取历史记录统计
export function getHistoryStats() {
  const history = getCurrentUserHistory()
  
  const stats = {
    total: history.length,
    completed: history.filter(item => item.status === 'completed').length,
    processing: history.filter(item => item.status === 'processing').length,
    failed: history.filter(item => item.status === 'failed').length,
    recent: history.slice(0, 10) // 最近10条记录
  }
  
  return stats
}

// 为测试用户创建示例历史记录
export function createSampleHistoryForCurrentUser(): HistoryRecord[] {
  try {
    const userInfo = localStorage.getItem('user_info')
    if (!userInfo) return []
    
    const user = JSON.parse(userInfo)
    return createSampleHistory(user.id)
  } catch (error) {
    console.error('创建示例历史记录失败:', error)
    return []
  }
}

// 搜索历史记录
export function searchHistory(query: string): HistoryRecord[] {
  const history = getCurrentUserHistory()
  
  if (!query.trim()) return history
  
  const lowerQuery = query.toLowerCase()
  return history.filter(record => 
    record.title.toLowerCase().includes(lowerQuery) ||
    record.description.toLowerCase().includes(lowerQuery) ||
    record.format.toLowerCase().includes(lowerQuery)
  )
}

// 按状态过滤历史记录
export function filterHistoryByStatus(status: 'all' | 'completed' | 'processing' | 'failed'): HistoryRecord[] {
  const history = getCurrentUserHistory()
  
  if (status === 'all') return history
  return history.filter(record => record.status === status)
}

// 按时间排序历史记录
export function sortHistoryByDate(history: HistoryRecord[], order: 'newest' | 'oldest' = 'newest'): HistoryRecord[] {
  return [...history].sort((a, b) => {
    // 已完成任务按完成时间排序；处理中/失败任务回退到创建时间。
    const dateA = new Date(a.completedAt || a.createdAt).getTime()
    const dateB = new Date(b.completedAt || b.createdAt).getTime()
    
    return order === 'newest' ? dateB - dateA : dateA - dateB
  })
}
