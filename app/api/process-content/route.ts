/**
 * 基于内容的文档格式化API
 * 真正将用户上传的内容按照格式要求重新排版并生成Word文档
 */

import { NextRequest, NextResponse } from 'next/server'
import { parseDocxFile, type ParsedDocument } from '@/lib/enhanced-docx-parser'
import { createFormattedDocumentFromContent, extractFormattingRules } from '@/lib/content-based-formatter'

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('file') as File
    const formatDescription = formData.get('formatDescription') as string
    const formattingInstructions = formData.get('formattingInstructions') as string
    
    if (!file) {
      return NextResponse.json(
        { error: '请选择要排版的文档文件' },
        { status: 400 }
      )
    }
    
    console.log('🚀 开始基于内容的文档格式化...')
    console.log('📄 文件:', file.name, '大小:', (file.size / 1024).toFixed(2), 'KB')
    console.log('📝 格式要求:', formatDescription?.substring(0, 100) + '...')
    
    // 1. 解析文档内容
    let parsedContent: ParsedDocument;
    try {
      parsedContent = await parseDocxFile(file);
      console.log('✅ 文档解析成功:')
      console.log('   标题:', parsedContent.title?.substring(0, 50))
      console.log('   作者数量:', parsedContent.authors?.length || 0)
      console.log('   章节数量:', parsedContent.sections?.length || 0)
      console.log('   参考文献数量:', parsedContent.references?.length || 0)
    } catch (error) {
      console.error('❌ 文档解析失败:', error)
      return NextResponse.json(
        { error: '文档解析失败，无法提取内容进行格式化', details: error instanceof Error ? error.message : '未知错误' },
        { status: 400 }
      )
    }
    
    // 2. 解析格式化指令
    let formattingRules;
    try {
      if (formattingInstructions) {
        const instructions = JSON.parse(formattingInstructions);
        formattingRules = extractFormattingRules(instructions);
        console.log('✅ 格式化规则提取成功')
      } else {
        // 使用默认格式规则
        formattingRules = {
          title: {
            alignment: 'center' as const,
            fontSize: '16pt',
            fontFamily: 'Times New Roman',
            bold: true,
          },
          authors: {
            alignment: 'center' as const,
            fontSize: '12pt',
            affiliationFormat: 'superscript' as const,
          },
          abstract: {
            fontSize: '10pt',
            indent: 'first-line' as const,
            keywordsFormat: 'bold' as const,
          },
          headings: {
            level1: {
              alignment: 'left' as const,
              fontSize: '14pt',
              bold: true,
              numbering: '1.' as const,
            },
            level2: {
              alignment: 'left' as const,
              fontSize: '13pt',
              bold: true,
              numbering: '1.1' as const,
            },
          },
          body: {
            alignment: 'justify' as const,
            fontSize: '12pt',
            fontFamily: 'Times New Roman',
            lineSpacing: '1.5',
            firstLineIndent: '2字符',
            paragraphSpacing: '6pt',
          },
          references: {
            style: 'APA' as const,
            hangingIndent: true,
            order: 'numeric' as const,
          },
          margins: {
            top: '2.54cm',
            bottom: '2.54cm',
            left: '3.17cm',
            right: '3.17cm',
          },
          page: {
            size: 'A4' as const,
            orientation: 'portrait' as const,
            columns: 'single' as const,
          },
        };
        console.log('📋 使用默认格式化规则')
      }
    } catch (error) {
      console.error('❌ 格式化规则解析失败:', error)
      return NextResponse.json(
        { error: '格式化规则解析失败', details: error instanceof Error ? error.message : '未知错误' },
        { status: 400 }
      )
    }
    
    // 3. 生成基于内容的Word文档
    try {
      const fileName = `${file.name.replace(/\.[^/.]+$/, "")}_formatted_${Date.now()}.docx`;
      console.log('📝 开始生成Word文档:', fileName)
      
      const blob = await createFormattedDocumentFromContent(
        parsedContent,
        formattingRules,
        formatDescription || '智能文档排版',
        fileName
      );
      
      console.log('✅ Word文档生成成功，大小:', blob.size, 'bytes')
      
      // 返回文档
      return new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Content-Length': blob.size.toString(),
        },
      });
      
    } catch (error) {
      console.error('❌ 生成Word文档失败:', error)
      return NextResponse.json(
        { error: '生成Word文档失败', details: error instanceof Error ? error.message : '未知错误' },
        { status: 500 }
      )
    }
    
  } catch (error) {
    console.error('处理文档时出错:', error)
    return NextResponse.json(
      { 
        error: '处理文档时出错',
        details: error instanceof Error ? error.message : '未知错误'
      },
      { status: 500 }
    )
  }
}

/**
 * 健康检查
 */
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    message: '基于内容的文档格式化API运行正常',
    timestamp: new Date().toISOString(),
  })
}