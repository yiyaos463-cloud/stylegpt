"use client"

import { useState, useEffect } from "react"
import { getCurrentUser, setCurrentUser as dbSetCurrentUser, clearCurrentUser as dbClearCurrentUser, UserData, verifyPassword as dbVerifyPassword, saveUser, getUser as dbGetUser, createUser as dbCreateUser } from "@/lib/user-database"

// 向后兼容的接口定义
export interface User extends UserData {
  picture?: string
}

// 验证邮箱格式
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

// 验证密码强度
export function validatePassword(password: string): { isValid: boolean; message?: string } {
  if (password.length < 6) {
    return { isValid: false, message: '密码长度至少6位' }
  }
  
  return { isValid: true }
}

// 生成随机验证码
export function generateVerificationCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

// 检查验证码是否过期
export function isCodeExpired(expiresAt: number): boolean {
  return Date.now() > expiresAt
}

// 用户管理工具 - 使用新的用户数据库系统
export function useAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted) return
    
    const checkAuth = () => {
      try {
        const currentUser = getCurrentUser()
        console.log('检查认证状态:', {
          hasCurrentUser: !!currentUser,
          userEmail: currentUser?.email
        })
        
        if (currentUser) {
          console.log('从数据库加载用户:', currentUser)
          setUser(currentUser as User)
        } else {
          console.log('未找到认证信息，清除用户状态')
          setUser(null)
        }
      } catch (error) {
        console.error('检查认证状态时出错:', error)
        setUser(null)
      } finally {
        setIsLoading(false)
      }
    }
    
    checkAuth()
    
    // 监听storage变化（兼容旧系统）
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === 'user_email' || event.key === 'user_authenticated' || event.key === 'user_info') {
        console.log('localStorage发生变化，重新检查认证状态:', event.key)
        checkAuth()
      }
    }
    
    window.addEventListener('storage', handleStorageChange)
    
    // 定期检查状态
    const interval = setInterval(checkAuth, 2000)
    
    return () => {
      window.removeEventListener('storage', handleStorageChange)
      clearInterval(interval)
    }
  }, [mounted])

  const login = (userData: User) => {
    if (!mounted) return false
    
    try {
      // 保存到数据库
      dbSetCurrentUser(userData)
      setUser(userData)
      return true
    } catch (error) {
      console.error('登录时出错:', error)
      return false
    }
  }

  const logout = () => {
    if (!mounted) return
    
    // 从数据库清除
    dbClearCurrentUser()
    setUser(null)
    
    // 重定向到首页
    window.location.href = '/'
  }

  const updateUser = (updates: Partial<User>) => {
    if (!mounted || !user) return false
    
    try {
      const updatedUser = { ...user, ...updates }
      // 更新数据库
      saveUser(updatedUser)
      dbSetCurrentUser(updatedUser)
      setUser(updatedUser)
      return true
    } catch (error) {
      console.error('更新用户信息时出错:', error)
      return false
    }
  }

  const checkAuth = () => {
    if (!mounted) return
    
    const currentUser = getCurrentUser()
    if (currentUser) {
      setUser(currentUser as User)
    } else {
      setUser(null)
    }
  }

  // 验证密码
  const verifyPassword = (email: string, password: string): boolean => {
    return dbVerifyPassword(email, password)
  }

  // 获取用户
  const getUser = (email: string): User | null => {
    return dbGetUser(email) as User | null
  }

  // 创建用户
  const createUser = (email: string, password?: string, name?: string): User => {
    return dbCreateUser(email, password, name) as User
  }

  const isAuthenticated = mounted ? !!getCurrentUser() : false

  return {
    user,
    isLoading: isLoading || !mounted,
    login,
    logout,
    updateUser,
    verifyPassword,
    getUser,
    createUser,
    isAuthenticated,
    checkAuth
  }
}