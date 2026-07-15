import type { DocumentFormatSettings } from './docx-format-editor'
import type { FormattingRules } from './content-based-formatter'

const DATABASE_NAME = 'stylegpt-generated-documents'
const STORE_NAME = 'documents'
const DATABASE_VERSION = 3
const JOB_STORE_NAME = 'pendingJobs'
const TEMPLATE_STORE_NAME = 'formatTemplates'

export interface StoredGeneratedDocument {
  id: string
  fileName: string
  blob: Blob
  createdAt: string
  editorHtml?: string
  formattingInstructions?: any
  editorSettings?: DocumentFormatSettings
  parsedContent?: any
  qualityReport?: any
}

export interface PendingDocumentJob {
  id: string
  file: File
  formatDescription: string
  template?: string | null
  templateFile?: File | null
  templateRules?: FormattingRules | null
  createdAt: string
}

export interface StoredFormatTemplate {
  id: string
  name: string
  file: File
  uploadedAt: string
  recognizedDescription?: string
  recognizedRules?: FormattingRules
  analysisSummary?: string
  analysisConfidence?: 'high' | 'medium' | 'low'
  analysisWarnings?: string[]
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('当前浏览器不支持文档二进制存储'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(JOB_STORE_NAME)) {
        database.createObjectStore(JOB_STORE_NAME, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(TEMPLATE_STORE_NAME)) {
        database.createObjectStore(TEMPLATE_STORE_NAME, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('无法打开文档存储'))
  })
}

export function base64ToDocxBlob(base64: string): Blob {
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}

export async function storeGeneratedDocument(document: StoredGeneratedDocument): Promise<void> {
  const database = await openDatabase()

  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(document)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('无法保存生成的文档'))
    transaction.onabort = () => reject(transaction.error || new Error('保存生成的文档已中止'))
  })

  database.close()
}

export async function getGeneratedDocument(id: string): Promise<StoredGeneratedDocument | null> {
  const database = await openDatabase()

  const document = await new Promise<StoredGeneratedDocument | undefined>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result as StoredGeneratedDocument | undefined)
    request.onerror = () => reject(request.error || new Error('无法读取生成的文档'))
  })

  database.close()
  return document || null
}

export async function storePendingJob(job: PendingDocumentJob): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(JOB_STORE_NAME, 'readwrite')
    transaction.objectStore(JOB_STORE_NAME).put(job)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('无法保存待处理任务'))
  })
  database.close()
}

export async function getPendingJob(id: string): Promise<PendingDocumentJob | null> {
  const database = await openDatabase()
  const job = await new Promise<PendingDocumentJob | undefined>((resolve, reject) => {
    const transaction = database.transaction(JOB_STORE_NAME, 'readonly')
    const request = transaction.objectStore(JOB_STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result as PendingDocumentJob | undefined)
    request.onerror = () => reject(request.error || new Error('无法读取待处理任务'))
  })
  database.close()
  return job || null
}

export async function deletePendingJob(id: string): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(JOB_STORE_NAME, 'readwrite')
    transaction.objectStore(JOB_STORE_NAME).delete(id)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('无法清理待处理任务'))
  })
  database.close()
}

export async function listFormatTemplates(): Promise<StoredFormatTemplate[]> {
  const database = await openDatabase()
  const templates = await new Promise<StoredFormatTemplate[]>((resolve, reject) => {
    const transaction = database.transaction(TEMPLATE_STORE_NAME, 'readonly')
    const request = transaction.objectStore(TEMPLATE_STORE_NAME).getAll()
    request.onsuccess = () => resolve((request.result as StoredFormatTemplate[]) || [])
    request.onerror = () => reject(request.error || new Error('无法读取模板'))
  })
  database.close()
  return templates.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
}

export async function storeFormatTemplate(template: StoredFormatTemplate): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(TEMPLATE_STORE_NAME, 'readwrite')
    transaction.objectStore(TEMPLATE_STORE_NAME).put(template)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('无法保存模板'))
  })
  database.close()
}

export async function deleteFormatTemplate(id: string): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(TEMPLATE_STORE_NAME, 'readwrite')
    transaction.objectStore(TEMPLATE_STORE_NAME).delete(id)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('无法删除模板'))
  })
  database.close()
}
