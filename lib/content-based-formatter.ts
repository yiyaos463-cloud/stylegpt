/**
 * 基于内容的格式化器
 * 真正将用户上传的内容按照格式要求重新排版
 */

import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, PageOrientation } from "docx";
import { ParsedDocument } from './enhanced-docx-parser';

export interface FormattingRules {
  title?: {
    alignment?: 'center' | 'left' | 'right';
    fontSize?: string; // e.g., "16pt"
    fontFamily?: string;
    bold?: boolean;
  };
  authors?: {
    alignment?: 'center' | 'left';
    fontSize?: string;
    fontFamily?: string;
    bold?: boolean;
    affiliationFormat?: 'superscript' | 'footnote' | 'brackets';
  };
  abstract?: {
    fontSize?: string;
    indent?: 'first-line' | 'none';
    keywordsFormat?: 'bold' | 'italic' | 'normal';
  };
  headings?: {
    level1?: {
      alignment?: 'left' | 'center';
      fontSize?: string;
      bold?: boolean;
      numbering?: '1.' | 'none';
    };
    level2?: {
      alignment?: 'left' | 'center';
      fontSize?: string;
      bold?: boolean;
      numbering?: '1.1' | 'none';
    };
    level3?: {
      alignment?: 'left' | 'center';
      fontSize?: string;
      bold?: boolean;
      numbering?: '1.1.1' | 'none';
    };
  };
  body?: {
    alignment?: 'justify' | 'left' | 'right';
    fontSize?: string;
    fontFamily?: string;
    lineSpacing?: string; // e.g., "1.5"
    firstLineIndent?: string; // e.g., "2字符"
    paragraphSpacing?: string; // e.g., "6pt"
  };
  references?: {
    style?: 'APA' | 'IEEE' | 'ACM' | 'Harvard';
    hangingIndent?: boolean;
    order?: 'numeric' | 'author-year';
  };
  margins?: {
    top?: string;
    bottom?: string;
    left?: string;
    right?: string;
    header?: string;
    footer?: string;
  };
  page?: {
    size?: 'A4' | 'Letter';
    orientation?: 'portrait' | 'landscape';
    columns?: 'single' | 'double';
    columnGap?: string;
  };
}

/**
 * 将格式规则转换为docx库可以理解的格式
 */
function convertFormattingRules(rules: FormattingRules) {
  const body = rules.body || {};
  const title = rules.title || {};
  const heading1 = rules.headings?.level1 || {};
  const heading2 = rules.headings?.level2 || {};
  
  return {
    // 字体配置
    fontFamily: body.fontFamily || "Times New Roman",
    fontSize: parseInt(body.fontSize?.replace('pt', '') || '12'),
    titleFontSize: parseInt(title.fontSize?.replace('pt', '') || '16'),
    heading1FontSize: parseInt(heading1.fontSize?.replace('pt', '') || '14'),
    heading2FontSize: parseInt(heading2.fontSize?.replace('pt', '') || '13'),
    
    // 对齐方式
    titleAlignment: title.alignment === 'center' ? AlignmentType.CENTER :
                    title.alignment === 'right' ? AlignmentType.RIGHT :
                    AlignmentType.LEFT,
    
    bodyAlignment: body.alignment === 'right' ? AlignmentType.RIGHT :
                   body.alignment === 'justify' ? AlignmentType.JUSTIFIED :
                   AlignmentType.LEFT,
    
    authorsAlignment: rules.authors?.alignment === 'center' ? AlignmentType.CENTER :
                      AlignmentType.LEFT,
    
    // 行间距
    lineSpacing: parseFloat(body.lineSpacing || '1.5') * 240, // docx使用240为单位
    
    // 段落间距
    paragraphSpacing: parseInt(body.paragraphSpacing?.replace('pt', '') || '6') * 20,
    
    // 首行缩进
    firstLineIndent: (() => {
      const raw = String(body.firstLineIndent || '')
      const amount = Number.parseFloat(raw)
      if (!Number.isFinite(amount)) return 0
      if (/字符|字/.test(raw)) return Math.round(amount * 240)
      if (/\b(?:in|inch)/i.test(raw)) return Math.round(amount * 1440)
      if (/\bmm\b/i.test(raw)) return Math.round(amount * 56.7)
      if (/\bcm\b/i.test(raw)) return Math.round(amount * 567)
      return 0
    })(),
  };
}

/**
 * 基于用户实际内容生成格式化文档
 */
export async function createFormattedDocumentFromContent(
  content: ParsedDocument,
  formattingRules: FormattingRules,
  userFormatDescription: string,
  fileName: string
): Promise<Blob> {
  console.log('📝 开始基于实际内容生成格式化文档...');
  console.log('📊 文档内容:', {
    标题: content.title,
    作者数量: content.authors?.length || 0,
    章节数量: content.sections?.length || 0,
    参考文献数量: content.references?.length || 0,
    格式要求: userFormatDescription.substring(0, 100) + '...'
  });
  
  const formatConfig = convertFormattingRules(formattingRules);
  const isLetter = formattingRules.page?.size === 'Letter';
  const isLandscape = formattingRules.page?.orientation === 'landscape';
  const columnGapCm = Number.parseFloat(String(formattingRules.page?.columnGap || '0.83')) || 0.83;
  const children: Paragraph[] = [];
  
  // 确保content有fullText字段
  const docContent = content as any;
  
  // 1. 标题 - 使用用户文档的实际标题
  if (content.title && content.title.trim()) {
    console.log('📌 添加标题:', content.title.substring(0, 50));
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: content.title,
            bold: formattingRules.title?.bold !== false,
            size: formatConfig.titleFontSize * 2, // docx使用半磅为单位
            font: formatConfig.fontFamily,
          })
        ],
        heading: HeadingLevel.TITLE,
        alignment: formatConfig.titleAlignment,
        spacing: {
          after: 480, // 24pt
        },
      })
    );
  } else if (docContent.fullText && docContent.fullText.trim()) {
    // 如果没有标题，尝试从全文中提取
    const lines = docContent.fullText.split('\n').filter((l: string) => l.trim());
    if (lines.length > 0 && lines[0].length < 200) {
      const extractedTitle = lines[0].trim();
      console.log('📌 从全文提取标题:', extractedTitle.substring(0, 50));
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: extractedTitle,
              bold: true,
              size: formatConfig.titleFontSize * 2,
              font: formatConfig.fontFamily,
            })
          ],
          heading: HeadingLevel.TITLE,
          alignment: formatConfig.titleAlignment,
          spacing: {
            after: 480,
          },
        })
      );
    }
  }
  
  if (!content.title && !docContent.fullText) {
    // 如果没有标题，使用文件名
    const defaultTitle = fileName.replace(/\.[^/.]+$/, "") || '文档';
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: defaultTitle,
            bold: true,
            size: formatConfig.titleFontSize * 2,
            font: formatConfig.fontFamily,
          })
        ],
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.CENTER,
        spacing: {
          after: 480,
        },
      })
    );
  }
  
  // 2. 作者 - 使用用户文档的实际作者
  if (content.authors && content.authors.length > 0) {
    const authorNames = content.authors.map(a => a.name).join(', ');
    console.log('👥 添加作者:', authorNames.substring(0, 50));
    
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: authorNames,
            size: (parseInt(formattingRules.authors?.fontSize?.replace('pt', '') || '12')) * 2,
            font: formatConfig.fontFamily,
          })
        ],
        alignment: formatConfig.authorsAlignment,
        spacing: {
          after: 240, // 12pt
        },
      })
    );
    
    // 作者机构信息
    const affiliations = content.authors
      .map(a => a.affiliation)
      .filter(a => a && a.trim())
      .filter((value, index, self) => self.indexOf(value) === index); // 去重
      
    if (affiliations.length > 0) {
      let affiliationText = '';
      
      if (formattingRules.authors?.affiliationFormat === 'superscript') {
        // 上标格式
        affiliationText = affiliations.join('; ');
      } else if (formattingRules.authors?.affiliationFormat === 'brackets') {
        // 括号格式
        affiliationText = `(${affiliations.join('; ')})`;
      } else {
        // 默认脚注格式
        affiliationText = affiliations.join('; ');
      }
      
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: affiliationText,
              size: 20, // 10pt
              font: formatConfig.fontFamily,
            })
          ],
          alignment: formatConfig.authorsAlignment,
          spacing: {
            after: 480,
          },
        })
      );
    }
  }
  
  // 3. 摘要 - 使用用户文档的实际摘要
  if (content.abstract && content.abstract.trim()) {
    console.log('📝 添加摘要:', content.abstract.length, '字符');
    
    // 摘要标题
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: "摘要",
            bold: true,
            size: formatConfig.heading1FontSize * 2,
            font: formatConfig.fontFamily,
          })
        ],
        spacing: {
          before: 480,
          after: 120,
        },
      })
    );
    
    // 摘要内容
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: content.abstract,
            size: (parseInt(formattingRules.abstract?.fontSize?.replace('pt', '') || '10')) * 2,
            font: formatConfig.fontFamily,
          })
        ],
        alignment: formatConfig.bodyAlignment,
        spacing: {
          after: 240,
        },
        indent: formattingRules.abstract?.indent === 'first-line' ? {
          firstLine: 480, // 首行缩进2字符
        } : undefined,
      })
    );
  }
  
  // 4. 关键词 - 使用用户文档的实际关键词
  if (content.keywords && content.keywords.length > 0) {
    console.log('🔑 添加关键词:', content.keywords.join(', '));
    
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: "关键词：",
            bold: formattingRules.abstract?.keywordsFormat === 'bold',
            italics: formattingRules.abstract?.keywordsFormat === 'italic',
            size: formatConfig.fontSize * 2,
            font: formatConfig.fontFamily,
          }),
          new TextRun({
            text: content.keywords.join('；'),
            size: formatConfig.fontSize * 2,
            font: formatConfig.fontFamily,
          })
        ],
        alignment: formatConfig.bodyAlignment,
        spacing: {
          after: 480,
        },
      })
    );
  }
  
  // 5. 正文章节 - 使用用户文档的实际章节内容
  if (content.sections && content.sections.length > 0) {
    console.log('📚 添加章节:', content.sections.length, '个');
    
    for (let i = 0; i < content.sections.length; i++) {
      const section = content.sections[i];
      console.log(`  章节${i + 1}: ${section.title} (层级${section.level})`);
      
      // 章节标题
      const headingLevel = section.level === 1 ? HeadingLevel.HEADING_1 : 
                          section.level === 2 ? HeadingLevel.HEADING_2 : 
                          HeadingLevel.HEADING_3;
      
      let titleText = section.title;
      
      // 添加编号
      if (formattingRules.headings?.level1?.numbering === '1.' && section.level === 1) {
        titleText = `${i + 1}. ${titleText}`;
      } else if (formattingRules.headings?.level2?.numbering === '1.1' && section.level === 2) {
        // 这里需要更智能的编号逻辑，简化处理
        titleText = `${Math.floor(i/2) + 1}.${(i % 2) + 1} ${titleText}`;
      }
      
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: titleText,
              bold: (section.level === 1 && formattingRules.headings?.level1?.bold !== false) ||
                    (section.level === 2 && formattingRules.headings?.level2?.bold !== false) ||
                    true,
              size: (section.level === 1 ? formatConfig.heading1FontSize : 
                     section.level === 2 ? formatConfig.heading2FontSize : formatConfig.fontSize) * 2,
              font: formatConfig.fontFamily,
            })
          ],
          heading: headingLevel,
          spacing: {
            before: section.level === 1 ? 480 : 240,
            after: 120,
          },
        })
      );
      
      // 章节内容 - 按段落分割
      if (section.content && section.content.trim()) {
        const paragraphs = section.content.split('\n').filter(p => p.trim());
        for (const paragraph of paragraphs) {
          if (paragraph.trim()) {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: paragraph,
                    size: formatConfig.fontSize * 2,
                    font: formatConfig.fontFamily,
                  })
                ],
                alignment: formatConfig.bodyAlignment,
                spacing: {
                  after: formatConfig.paragraphSpacing,
                },
                indent: formatConfig.firstLineIndent > 0 ? {
                  firstLine: formatConfig.firstLineIndent,
                } : undefined,
              })
            );
          }
        }
      }
    }
  } else if (docContent.fullText && docContent.fullText.trim()) {
    // 如果没有章节结构，但有全文内容，直接显示全文
    console.log('📄 添加全文内容:', docContent.fullText.length, '字符');
    
    // 添加默认章节标题
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: "正文",
            bold: true,
            size: formatConfig.heading1FontSize * 2,
            font: formatConfig.fontFamily,
          })
        ],
        heading: HeadingLevel.HEADING_1,
        spacing: {
          before: 480,
          after: 120,
        },
      })
    );
    
    // 按段落分割全文
    const paragraphs = docContent.fullText.split('\n').filter((p: string) => p.trim());
    for (const paragraph of paragraphs) {
      if (paragraph.trim()) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: paragraph,
                size: formatConfig.fontSize * 2,
                font: formatConfig.fontFamily,
              })
            ],
            alignment: formatConfig.bodyAlignment,
            spacing: {
              after: formatConfig.paragraphSpacing,
            },
            indent: formatConfig.firstLineIndent > 0 ? {
              firstLine: formatConfig.firstLineIndent,
            } : undefined,
          })
        );
      }
    }
  }
  
  // 6. 参考文献 - 使用用户文档的实际参考文献
  if (content.references && content.references.length > 0) {
    console.log('📚 添加参考文献:', content.references.length, '条');
    
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: "参考文献",
            bold: true,
            size: formatConfig.heading1FontSize * 2,
            font: formatConfig.fontFamily,
          })
        ],
        heading: HeadingLevel.HEADING_1,
        spacing: {
          before: 480,
          after: 240,
        },
      })
    );
    
    for (const reference of content.references) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: reference,
              size: formatConfig.fontSize * 2,
              font: formatConfig.fontFamily,
            })
          ],
          alignment: AlignmentType.LEFT,
          spacing: {
            after: 120,
          },
          indent: formattingRules.references?.hangingIndent ? {
            hanging: 480, // 悬挂缩进
          } : undefined,
        })
      );
    }
  }
  
  // 创建文档
  const doc = new Document({
    creator: "StyleGPT",
    title: content.title || fileName.replace(/\.[^/.]+$/, ""),
    description: `基于用户上传内容格式化的文档 - ${userFormatDescription?.substring(0, 50) || '智能排版'}`,
    sections: [{
      properties: {
        page: {
          size: {
            width: isLetter ? 12240 : 11906,
            height: isLetter ? 15840 : 16838,
            orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
          },
          margin: {
            top: formattingRules.margins?.top ? parseFloat(String(formattingRules.margins.top)) * 567 : 1440,    // 2.54cm
            bottom: formattingRules.margins?.bottom ? parseFloat(String(formattingRules.margins.bottom)) * 567 : 1440, // 2.54cm
            left: formattingRules.margins?.left ? parseFloat(String(formattingRules.margins.left)) * 567 : 1800,   // 3.17cm
            right: formattingRules.margins?.right ? parseFloat(String(formattingRules.margins.right)) * 567 : 1800,  // 3.17cm
          },
        },
        column: {
          count: formattingRules.page?.columns === 'double' ? 2 : 1,
          space: Math.round(columnGapCm * 567),
          equalWidth: true,
        },
      },
      children,
    }],
  });
  
  // 生成文档
  const blob = await Packer.toBlob(doc);
  console.log('✅ 基于内容的格式化文档生成成功，大小:', blob.size, 'bytes');
  
  return blob;
}

/**
 * 从格式化指令中提取格式规则
 */
export function extractFormattingRules(formattingInstructions: any): FormattingRules {
  if (!formattingInstructions) {
    return getDefaultFormattingRules();
  }
  
  return {
    title: formattingInstructions.formattingInstructions?.title,
    authors: formattingInstructions.formattingInstructions?.authors,
    abstract: formattingInstructions.formattingInstructions?.abstract,
    headings: formattingInstructions.formattingInstructions?.headings,
    body: formattingInstructions.formattingInstructions?.body,
    references: formattingInstructions.formattingInstructions?.references,
    margins: formattingInstructions.formattingInstructions?.margins,
    page: formattingInstructions.formattingInstructions?.page,
  };
}

/**
 * 默认格式规则
 */
function getDefaultFormattingRules(): FormattingRules {
  return {
    title: {
      alignment: 'center',
      fontSize: '16pt',
      fontFamily: 'Times New Roman',
      bold: true,
    },
    authors: {
      alignment: 'center',
      fontSize: '12pt',
      affiliationFormat: 'superscript',
    },
    abstract: {
      fontSize: '10pt',
      indent: 'first-line',
      keywordsFormat: 'bold',
    },
    headings: {
      level1: {
        alignment: 'left',
        fontSize: '14pt',
        bold: true,
        numbering: '1.',
      },
      level2: {
        alignment: 'left',
        fontSize: '13pt',
        bold: true,
        numbering: '1.1',
      },
    },
    body: {
      alignment: 'justify',
      fontSize: '12pt',
      fontFamily: 'Times New Roman',
      lineSpacing: '1.5',
      firstLineIndent: '2字符',
      paragraphSpacing: '6pt',
    },
    references: {
      style: 'APA',
      hangingIndent: true,
      order: 'numeric',
    },
    margins: {
      top: '2.54cm',
      bottom: '2.54cm',
      left: '3.17cm',
      right: '3.17cm',
      header: '1.27cm',
      footer: '1.27cm',
    },
    page: {
      size: 'A4',
      orientation: 'portrait',
      columns: 'single',
    },
  };
}
