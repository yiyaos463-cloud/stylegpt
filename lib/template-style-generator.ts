/**
 * 模板样式生成器（Content-into-Template）
 *
 * 设计原则（与之前逐段属性拷贝方案不同的根本性方案）：
 * - 模板文件是格式权威：直接以模板 DOCX 包为最终输出的壳，
 *   页面设置、分栏、页眉页脚、styles.xml 全部保持模板原样，不做任何拼接修改。
 * - 用户内容是内容权威：只使用 AI 从用户文档中识别出的结构化内容
 *   （标题/作者/摘要/关键词/章节/参考文献），不保留用户文档的任何 XML 片段。
 * - 新段落只引用模板自身的样式 ID（w:pStyle），不拷贝 run/paragraph 属性，
 *   避免把模板某个样例段落偶然带有的 keepNext/pageBreakBefore 等属性
 *   污染到大量正文段落，这是导致页数异常暴涨的根因之一。
 */

import JSZip from 'jszip';
import type { FormattingRules } from './content-based-formatter';
import { makeDocxDirectlyEditable } from './docx-editability';

export interface TemplateContentData {
  title: string;
  authors: string[];
  authorDetails?: Array<{
    name: string;
    affiliationLines?: string[];
    city?: string;
    email?: string;
  }>;
  abstract: string;
  keywords: string[];
  sections: Array<{ level: number; title: string; content: string }>;
  references: string[];
}

type ContentRole =
  | 'title'
  | 'authors'
  | 'abstract'
  | 'keywords'
  | 'heading1'
  | 'heading2'
  | 'body'
  | 'references';

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function encodeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function paragraphText(xml: string): string {
  const tokens = xml.match(/<w:t\b[^>]*>[\s\S]*?<\/w:t>/gi) || [];
  return tokens
    .map(token => decodeXml(token.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/i)?.[1] || ''))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function paragraphStyleId(xml: string): string {
  return xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"[^>]*\/?\s*>/i)?.[1] || '';
}

/**
 * 识别模板中每个段落对应的内容角色，只取其 styleId（不取任何格式细节）
 */
function classifyRole(xml: string, text: string, index: number): ContentRole {
  const style = paragraphStyleId(xml).toLowerCase();
  const normalized = text.replace(/\s+/g, ' ').trim();
  const outlineLevel = Number(xml.match(/<w:outlineLvl\b[^>]*w:val="(\d+)"/i)?.[1] ?? -1);

  if (/title|标题|题名/.test(style) && !/sub|副/.test(style)) return 'title';
  if (/author|作者|affiliation|单位/.test(style) || /^(author|作者)(s|姓名)?\s*[:：]?/i.test(normalized)) return 'authors';
  if (/keyword|关键词|索引词/.test(style) || /^(keywords?|关键词|索引词)\s*[:：—-]/i.test(normalized)) return 'keywords';
  if (/abstract|摘要/.test(style) || /^(abstract|摘要)(?:\s*[:：—-]|\s*$)/i.test(normalized)) return 'abstract';
  if (/reference|bibliography|参考文献/.test(style) || /^(references|bibliography|参考文献)$/i.test(normalized)) return 'references';
  if (/heading\s*2|heading2|标题\s*2|二级/.test(style) || outlineLevel === 1) return 'heading2';
  if (/heading|标题|head\s*1/.test(style) || outlineLevel === 0) return 'heading1';
  if (/^\d+\.\d+(?:\.\d+)*\s+/.test(normalized)) return 'heading2';
  if (/^(?:\d+\.?|[一二三四五六七八九十]+[、.])\s+/.test(normalized) && normalized.length < 180) return 'heading1';
  if (index === 0 && normalized.length > 0 && normalized.length < 240) return 'title';
  return 'body';
}

interface TemplateParagraph {
  xml: string;
  text: string;
  styleId: string;
  role: ContentRole;
}

function parseTemplateParagraphs(bodyXml: string): TemplateParagraph[] {
  return Array.from(bodyXml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi))
    .map((match, index) => {
      const xml = match[0];
      const text = paragraphText(xml);
      return { xml, text, styleId: paragraphStyleId(xml), role: classifyRole(xml, text, index) };
    })
    .filter(paragraph => paragraph.text.length > 0);
}

/**
 * 为每个内容角色选定模板中的真实样例段落。
 * 不只保存 styleId，还保留样例段落的直接段落/字符格式；很多会议模板
 * 全部使用 Normal 样式，视觉差异实际写在 w:pPr / w:rPr 中。
 */
function resolveRoleSamples(paragraphs: TemplateParagraph[]): Record<ContentRole, TemplateParagraph> {
  const bodyCandidates = paragraphs.filter(p => p.role === 'body');
  const frequency = new Map<string, number>();
  for (const paragraph of bodyCandidates) {
    const pPr = paragraph.xml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '';
    const rPr = paragraph.xml.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i)?.[0] || '';
    const key = `${paragraph.styleId}|${pPr}|${rPr}`;
    frequency.set(key, (frequency.get(key) || 0) + 1);
  }
  const bodySample = bodyCandidates
    .map(paragraph => {
      const pPr = paragraph.xml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '';
      const rPr = paragraph.xml.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i)?.[0] || '';
      return { paragraph, count: frequency.get(`${paragraph.styleId}|${pPr}|${rPr}`) || 0 };
    })
    .sort((left, right) => right.count - left.count || right.paragraph.text.length - left.paragraph.text.length)[0]?.paragraph
    || paragraphs[0];

  if (!bodySample) throw new Error('模板中没有可用于识别正文格式的段落');

  const find = (role: ContentRole) => paragraphs.find(p => p.role === role);
  const lastOf = (role: ContentRole) => paragraphs.filter(p => p.role === role).at(-1);
  const followingBody = (role: ContentRole) => {
    const index = paragraphs.findIndex(paragraph => paragraph.role === role);
    return index < 0 ? undefined : paragraphs.slice(index + 1).find(paragraph => paragraph.role === 'body');
  };

  return {
    title: find('title') ?? bodySample,
    authors: find('authors') ?? bodySample,
    abstract: lastOf('abstract') ?? bodySample,
    keywords: find('keywords') ?? bodySample,
    heading1: find('heading1') ?? bodySample,
    heading2: find('heading2') ?? find('heading1') ?? bodySample,
    body: bodySample,
    references: followingBody('references') ?? bodySample,
  };
}

function styleElements(stylesXml: string): Map<string, string> {
  const styles = new Map<string, string>();
  for (const match of stylesXml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/gi)) {
    const id = match[0].match(/w:styleId="([^"]+)"/i)?.[1];
    if (id) styles.set(id, match[0]);
  }
  return styles;
}

function effectiveStyle(sample: TemplateParagraph, stylesXml: string, property: 'pPr' | 'rPr'): string {
  const styles = styleElements(stylesXml);
  const chain: string[] = [];
  const seen = new Set<string>();
  let id = sample.styleId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    if (!style) break;
    chain.unshift(style.match(new RegExp(`<w:${property}\\b[^>]*>([\\s\\S]*?)<\\/w:${property}>`, 'i'))?.[1] || '');
    id = style.match(/<w:basedOn\b[^>]*w:val="([^"]+)"/i)?.[1] || '';
  }
  const defaults = stylesXml.match(new RegExp(`<w:${property}Default\\b[^>]*>([\\s\\S]*?)<\\/w:${property}Default>`, 'i'))?.[1] || '';
  const direct = sample.xml.match(new RegExp(`<w:${property}\\b[^>]*>([\\s\\S]*?)<\\/w:${property}>`, 'i'))?.[1] || '';
  return defaults + chain.join('') + direct;
}

function lastVal(xml: string, tag: string): string | undefined {
  return Array.from(xml.matchAll(new RegExp(`<w:${tag}\\b[^>]*w:val="([^"]+)"`, 'gi'))).at(-1)?.[1];
}

function sampleTypography(sample: TemplateParagraph, stylesXml: string, fallbackSize: number) {
  const pPr = effectiveStyle(sample, stylesXml, 'pPr');
  const rPr = effectiveStyle(sample, stylesXml, 'rPr');
  const fonts = Array.from(rPr.matchAll(/<w:rFonts\b([^>]*)/gi)).at(-1)?.[1] || '';
  const font = fonts.match(/w:(?:ascii|hAnsi|eastAsia)="([^"]+)"/i)?.[1] || 'Times New Roman';
  const size = Number(lastVal(rPr, 'sz') || fallbackSize * 2) / 2;
  const jc = lastVal(pPr, 'jc') || 'left';
  const alignment = jc === 'both' || jc === 'distribute' ? 'justify' : jc === 'center' ? 'center' : jc === 'right' ? 'right' : 'left';
  const line = Number(Array.from(pPr.matchAll(/<w:spacing\b[^>]*w:line="([^"]+)"/gi)).at(-1)?.[1] || 360) / 240;
  return { font, size, alignment, line, bold: /<w:b\b(?![^>]*w:val="(?:0|false)")/i.test(rPr) };
}

/** Read the actual typography samples used by the uploaded Word template for browser preview. */
export async function analyzeTemplateFormatting(templateFile: File): Promise<FormattingRules> {
  const zip = await JSZip.loadAsync(await templateFile.arrayBuffer());
  const [documentXml, stylesXml] = await Promise.all([
    zip.file('word/document.xml')?.async('text'),
    zip.file('word/styles.xml')?.async('text'),
  ]);
  if (!documentXml) throw new Error('无法读取模板正文格式');
  const body = documentXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i)?.[1] || '';
  const samples = resolveRoleSamples(parseTemplateParagraphs(body));
  const styles = stylesXml || '';
  const title = sampleTypography(samples.title, styles, 16);
  const bodyStyle = sampleTypography(samples.body, styles, 12);
  const heading1 = sampleTypography(samples.heading1, styles, 14);
  const heading2 = sampleTypography(samples.heading2, styles, 13);
  const authors = sampleTypography(samples.authors, styles, 12);
  // Word 有两种合法的分栏写法：w:num="2"，或在 w:cols 内放两个 w:col。
  // 之前只识别第一种，导致部分真实双栏模板被误报为单栏。
  const columnCounts = Array.from(documentXml.matchAll(/<w:cols\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:cols>)/gi))
    .map(match => {
      const declared = Number(match[1].match(/w:num="(\d+)"/i)?.[1] || 0);
      const explicitColumns = (match[2]?.match(/<w:col\b/gi) || []).length;
      return Math.max(declared, explicitColumns, 1);
    });
  const isDoubleColumn = columnCounts.some(count => count >= 2);
  const columnSpaceTwips = Number(
    Array.from(documentXml.matchAll(/<w:cols\b([^>]*)/gi)).at(-1)?.[1].match(/w:space="(\d+)"/i)?.[1] || 720
  );
  const landscape = /<w:pgSz\b[^>]*w:orient="landscape"/i.test(documentXml);
  const pgSz = Array.from(documentXml.matchAll(/<w:pgSz\b([^>]*)/gi)).at(-1)?.[1] || '';
  const pageWidth = Number(pgSz.match(/w:w="(\d+)"/i)?.[1] || 11906);
  const pageHeight = Number(pgSz.match(/w:h="(\d+)"/i)?.[1] || 16838);
  const shortSide = Math.min(pageWidth, pageHeight);
  const longSide = Math.max(pageWidth, pageHeight);
  const isLetter = Math.abs(shortSide - 12240) + Math.abs(longSide - 15840)
    < Math.abs(shortSide - 11906) + Math.abs(longSide - 16838);
  const pgMar = Array.from(documentXml.matchAll(/<w:pgMar\b([^>]*)/gi)).at(-1)?.[1] || '';
  const margin = (name: string, fallback: number) => {
    const twips = Number(pgMar.match(new RegExp(`w:${name}="(\\d+)"`, 'i'))?.[1]);
    return `${(Number.isFinite(twips) && twips > 0 ? twips / 567 : fallback).toFixed(2)}cm`;
  };
  return {
    title: { alignment: (title.alignment === 'justify' ? 'left' : title.alignment) as 'left' | 'center' | 'right', fontSize: `${title.size}pt`, fontFamily: title.font, bold: title.bold },
    authors: { alignment: authors.alignment === 'center' ? 'center' : 'left', fontSize: `${authors.size}pt`, fontFamily: authors.font, bold: authors.bold },
    headings: {
      level1: { alignment: heading1.alignment === 'center' ? 'center' : 'left', fontSize: `${heading1.size}pt`, bold: heading1.bold },
      level2: { alignment: heading2.alignment === 'center' ? 'center' : 'left', fontSize: `${heading2.size}pt`, bold: heading2.bold },
    },
    body: { alignment: bodyStyle.alignment as 'left' | 'right' | 'justify', fontSize: `${bodyStyle.size}pt`, fontFamily: bodyStyle.font, lineSpacing: String(bodyStyle.line), paragraphSpacing: '0pt', firstLineIndent: '0字符' },
    margins: { top: margin('top', 2.54), bottom: margin('bottom', 2.54), left: margin('left', 2.54), right: margin('right', 2.54) },
    page: { size: isLetter ? 'Letter' : 'A4', orientation: landscape ? 'landscape' : 'portrait', columns: isDoubleColumn ? 'double' : 'single', columnGap: `${(columnSpaceTwips / 567).toFixed(2)}cm` },
  };
}

function buildParagraph(text: string, sample: TemplateParagraph): string {
  const samplePPr = sample.xml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '';
  const sampleRPr = sample.xml.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i)?.[0] || '';
  const pStyle = sample.styleId ? `<w:pStyle w:val="${encodeXml(sample.styleId)}"/>` : '';
  const safePPr = samplePPr
    .replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/gi, '')
    .replace(/<w:pageBreakBefore\b[^>]*\/?\s*>/gi, '')
    .replace(/<w:keepNext\b[^>]*\/?\s*>/gi, '')
    .replace(/<w:keepLines\b[^>]*\/?\s*>/gi, '')
    .replace(/<w:pStyle\b[^>]*\/?\s*>/gi, '')
    .replace(/^<w:pPr[^>]*>|<\/w:pPr>$/gi, '');
  const paragraphProperties = pStyle || safePPr ? `<w:pPr>${pStyle}${safePPr}</w:pPr>` : '';
  const safeText = encodeXml(text);
  return `<w:p>${paragraphProperties}<w:r>${sampleRPr}<w:t xml:space="preserve">${safeText}</w:t></w:r></w:p>`;
}

/**
 * 把结构化内容转换为段落 XML 列表（不含 sectPr，页面几何完全交给模板自身）
 */
function buildContentParagraphs(data: TemplateContentData, samples: Record<ContentRole, TemplateParagraph>): string {
  const paragraphs: string[] = [];

  if (data.title?.trim()) {
    paragraphs.push(buildParagraph(data.title.trim(), samples.title));
  }
  if (data.authors?.length) {
    paragraphs.push(buildParagraph(data.authors.join(', '), samples.authors));
  }
  if (data.abstract?.trim()) {
    paragraphs.push(buildParagraph(`Abstract—${data.abstract.trim()}`, samples.abstract));
  }
  if (data.keywords?.length) {
    paragraphs.push(buildParagraph(`Keywords—${data.keywords.join(', ')}`, samples.keywords));
  }

  for (const section of data.sections || []) {
    if (section.title?.trim()) {
      const headingSample = section.level >= 2 ? samples.heading2 : samples.heading1;
      paragraphs.push(buildParagraph(section.title.trim(), headingSample));
    }
    const bodyParagraphs = (section.content || '').split('\n').map(p => p.trim()).filter(Boolean);
    for (const paragraph of bodyParagraphs) {
      paragraphs.push(buildParagraph(paragraph, samples.body));
    }
  }

  if (data.references?.length) {
    paragraphs.push(buildParagraph('References', samples.heading1));
    for (const reference of data.references) {
      paragraphs.push(buildParagraph(reference, samples.references));
    }
  }

  return paragraphs.join('');
}

/**
 * 以模板包为壳，仅替换正文段落，页面几何/分节/页眉页脚/样式表全部保留模板原状。
 *
 * 支持模板常见的两种正文结构：
 * - 单分节：body 中只有一个 body 级 sectPr，全部内容放在它之前。
 * - 多分节（如 IEEE 常见的“标题单栏 + 正文双栏”）：body 中有若干“段落内嵌 sectPr”
 *   （分节符），我们把标题/作者/摘要/关键词放进第一个分节，正文与参考文献放进最后一个分节，
 *   分节属性本身原样保留，不做任何改动。
 */
export async function generateContentIntoTemplate(
  templateFile: File,
  content: TemplateContentData
): Promise<Blob> {
  console.log('📋 以模板为壳生成文档，仅替换正文内容...');

  const templateZip = await JSZip.loadAsync(await templateFile.arrayBuffer());
  const documentXml = await templateZip.file('word/document.xml')?.async('text');
  if (!documentXml) throw new Error('无法读取模板正文内容');

  const bodyMatch = documentXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  if (!bodyMatch) throw new Error('模板缺少有效的 Word 正文区域');
  const bodyXml = bodyMatch[1];

  const templateParagraphs = parseTemplateParagraphs(bodyXml);
  if (templateParagraphs.length === 0) throw new Error('模板中没有可用于识别样式的段落');
  const roleSamples = resolveRoleSamples(templateParagraphs);

  console.log('🎯 角色对应的模板样例:', Object.fromEntries(
    Object.entries(roleSamples).map(([role, sample]) => [role, {
      styleId: sample.styleId || '(直接格式)',
      sampleText: sample.text.substring(0, 40),
    }])
  ));

  // 段落内嵌的分节符（如 "标题区单栏 → 正文区双栏"），本身原样保留在正确位置。
  // 只保留分节符段落本身（<w:pPr><w:sectPr>...），丢弃模板在各分节里原有的所有内容段落，
  // 因为这些段落已经被新内容完全替代，若不丢弃就会导致内容重复、页数暴涨。
  const sectionBreakParagraphs = Array.from(
    bodyXml.matchAll(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>[\s\S]*?<\/w:p>/gi)
  ).map(match => match[0]);
  // body 级最终 sectPr（body 的最后一个直接子元素，不属于任何段落）。
  // 注意：不能用「懒惰量词 + $ 锁定」的单次 match 来找它——当 body 中存在多个
  // <w:sectPr> 时，正则引擎会从第一个 <w:sectPr> 开始尝试，因为紧跟其后不满足 \s*$，
  // 会不断回溯把 [\s\S]*? 一直扩展到最后一个 </w:sectPr>，导致整个匹配把两个
  // sectPr 之间的所有旧内容都吞进去，造成内容重复。这里改用 matchAll 逐个非重叠
  // 提取，再取最后一个，就不会有跨多个 sectPr 回溯的问题。
  const allSectPrMatches = Array.from(bodyXml.matchAll(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/gi));
  const lastSectPrMatch = allSectPrMatches.at(-1);
  const finalSectPr =
    lastSectPrMatch && bodyXml.slice(lastSectPrMatch.index! + lastSectPrMatch[0].length).trim() === ''
      ? lastSectPrMatch[0]
      : '';

  const contentParagraphsXml = buildContentParagraphs(content, roleSamples);

  let newBodyXml: string;
  if (sectionBreakParagraphs.length > 0) {
    // 多分节模板：前置内容（标题/作者/摘要/关键词）放入第一分节，
    // 正文与参考文献放入最后一个分节；分节符段落本身保持原样、位置不变，
    // 但分节符前后的模板旧段落一律不保留。
    const frontParagraphs = buildContentParagraphs(
      { ...content, sections: [], references: [] },
      roleSamples
    );
    const bodyOnlyParagraphs = buildContentParagraphs(
      { title: '', authors: [], abstract: '', keywords: [], sections: content.sections, references: content.references },
      roleSamples
    );
    // 只使用第一个分节符标记分节边界，其余分节符（如果模板有更多分节）一律丢弃，
    // 因为我们只把内容分成"前置区"和"正文区"两段。
    newBodyXml =
      frontParagraphs +
      sectionBreakParagraphs[0] +
      bodyOnlyParagraphs +
      finalSectPr;
  } else {
    newBodyXml = contentParagraphsXml + finalSectPr;
  }

  const newDocumentXml = documentXml.replace(
    /(<w:body\b[^>]*>)[\s\S]*?(<\/w:body>)/i,
    (_match, start, end) => `${start}${newBodyXml}${end}`
  );

  templateZip.file('word/document.xml', newDocumentXml);

  await makeDocxDirectlyEditable(templateZip);

  const output = await templateZip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  console.log('✅ 生成完成，大小:', output.size, 'bytes');
  return output;
}
