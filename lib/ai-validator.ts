/**
 * AI 识别结果验证器
 * 用于循环工程验证，确保 AI 识别结果的准确性
 */

export interface DocumentData {
  title: string;
  authors: string[];
  abstract: string;
  keywords: string[];
  sections: Array<{
    level: number;
    title: string;
    content: string;
  }>;
  references: string[];
}

export interface ValidationResult {
  isValid: boolean;
  issues: string[];
  severity: 'critical' | 'warning' | 'info';
}

/**
 * 验证文档数据的完整性和合理性
 */
export function validateDocumentData(data: any): ValidationResult {
  const issues: string[] = [];
  let severity: 'critical' | 'warning' | 'info' = 'info';

  // 1. 检查标题
  if (!data.title || typeof data.title !== 'string' || data.title.trim().length <= 2) {
    issues.push('标题缺失或过短');
    severity = 'critical';
  }

  // 2. 检查作者
  if (!Array.isArray(data.authors) || data.authors.length === 0) {
    issues.push('作者列表为空');
    severity = 'critical';
  } else {
    // 检查作者名是否有效
    const invalidAuthors = data.authors.filter((a: any) => 
      typeof a !== 'string' || a.trim().length === 0
    );
    if (invalidAuthors.length > 0) {
      issues.push(`有 ${invalidAuthors.length} 个作者名无效`);
      severity = severity === 'critical' ? 'critical' : 'warning';
    }
  }

  // 3. 检查章节
  if (!Array.isArray(data.sections) || data.sections.length === 0) {
    issues.push('章节列表为空');
    severity = 'critical';
  } else {
    // 检查每个章节
    data.sections.forEach((section: any, index: number) => {
      if (!section.title || section.title.trim().length === 0) {
        issues.push(`第 ${index + 1} 个章节标题缺失`);
        severity = severity === 'critical' ? 'critical' : 'warning';
      }
      
      if (!section.content || section.content.trim().length === 0) {
        issues.push(`第 ${index + 1} 个章节内容为空（标题: ${section.title}）`);
        if (severity !== 'critical') severity = 'warning';
      }

      if (typeof section.level !== 'number' || section.level < 1) {
        issues.push(`第 ${index + 1} 个章节层级无效`);
        if (severity !== 'critical') severity = 'warning';
      }
    });
  }

  // 4. 检查摘要
  if (!data.abstract || typeof data.abstract !== 'string' || data.abstract.trim().length < 20) {
    issues.push('摘要缺失或过短');
    if (severity !== 'critical') severity = 'warning';
  }

  // 5. 检查关键词
  if (!Array.isArray(data.keywords) || data.keywords.length === 0) {
    issues.push('关键词列表为空');
    // 关键词缺失不是严重问题
  }

  // 6. 检查参考文献格式
  if (Array.isArray(data.references) && data.references.length > 0) {
    const unnumberedRefs = data.references.filter((ref: string) => 
      !ref.match(/^\[\d+\]/) && !ref.match(/^\d+\./)
    );
    
    if (unnumberedRefs.length > 0) {
      issues.push(`有 ${unnumberedRefs.length} 条参考文献缺少编号`);
      // 尝试自动编号
      data.references = data.references.map((ref: string, index: number) => {
        if (!ref.match(/^\[\d+\]/) && !ref.match(/^\d+\./)) {
          return `[${index + 1}] ${ref}`;
        }
        return ref;
      });
    }
  }

  return {
    isValid: severity !== 'critical',
    issues,
    severity
  };
}

/**
 * 使用默认值填充缺失的必需字段
 */
export function fillDefaultValues(data: any, fileName?: string): DocumentData {
  return {
    title: data.title || fileName?.replace(/\.[^/.]+$/, '') || '未命名文档',
    authors: Array.isArray(data.authors) && data.authors.length > 0 
      ? data.authors.filter((a: any) => typeof a === 'string' && a.trim().length > 0)
      : ['作者待补充'],
    abstract: data.abstract || '摘要待补充',
    keywords: Array.isArray(data.keywords) ? data.keywords : [],
    sections: Array.isArray(data.sections) && data.sections.length > 0
      ? data.sections.map((s: any) => ({
          level: s.level || 1,
          title: s.title || '未命名章节',
          content: s.content || ''
        }))
      : [{ level: 1, title: '正文', content: '内容待补充' }],
    references: Array.isArray(data.references) ? data.references : []
  };
}

/**
 * 构建修正请求的用户提示
 */
export function buildCorrectionPrompt(
  originalText: string, 
  currentData: any, 
  issues: string[]
): string {
  return `之前的识别结果存在以下问题：
${issues.map(issue => `- ${issue}`).join('\n')}

当前识别的数据：
${JSON.stringify(currentData, null, 2)}

请重新分析原始文档文本，修正上述问题，并返回完整的结构化 JSON。

原始文档文本：
${originalText}`;
}
