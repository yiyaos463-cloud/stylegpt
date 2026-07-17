/**
 * 文档处理 API
 *
 * 模式一（有模板文件）：AI 识别用户文档内容 → 以模板文件本身为壳 →
 *   只替换正文段落文本，页面几何/分栏/页眉页脚/样式表完全保留模板原状。
 *   不拷贝用户文档的任何格式属性，避免模板样例段落的分页/分节属性
 *   污染到大量正文段落导致页数暴涨。
 * 模式二（无模板文件）：AI 识别 + 内置简单样式生成文档。
 */

import { NextRequest, NextResponse } from 'next/server';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import OpenAI from 'openai';
import {
  type TemplateContentData,
  analyzeTemplateFormatting,
} from '@/lib/template-style-generator';
import { generateFromTemplatePreservingFormat } from '@/lib/template-based-docx-generator';
import { applyIEEEConferenceFormattingToDocx, IEEE_CONFERENCE_RULES } from '@/lib/ieee-conference-word';
import { applyICEESubmissionFormattingToDocx, ICEE_SUBMISSION_RULES } from '@/lib/icee-icce-word';
import { applyICEELSubmissionFormattingToDocx, ICEEL_SUBMISSION_RULES } from '@/lib/iceel-acm-word';
import { applyGCCCEFormattingToDocx, GCCCE_EN_RULES } from '@/lib/gccce-word';
import {
  validateDocumentData,
  fillDefaultValues,
  buildCorrectionPrompt,
} from '@/lib/ai-validator';
import { createFormattedDocumentFromContent, type FormattingRules } from '@/lib/content-based-formatter';
import { formattingRulesToInstructions, parseFormatDescription } from '@/lib/format-description-parser';
import { normalizeFormattingRules } from '@/lib/formatting-rules-normalizer';
import { analyzeLatexFormatting } from '@/lib/latex-format-analyzer';
import { readLatexProject } from '@/lib/latex-project-reader';
import { runDocxFormatLoop } from '@/lib/docx-format-loop';
import { getTopLevelBodyElements } from '@/lib/ooxml-body-elements';

export const runtime = 'nodejs';
export const maxDuration = 300;

const openai = new OpenAI({
  apiKey: process.env.QWEN_API_KEY,
  baseURL: process.env.QWEN_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  // Keep one slow model call from consuming the whole Vercel invocation. The
  // SDK otherwise waits much longer than the page can provide useful feedback.
  timeout: 90_000,
  maxRetries: 1,
});

// 注意：当前业务空间专属域名下，qwen-max 返回的是非 OpenAI 兼容的简化格式
// （{finish_reason, text}，没有 choices 数组），而 qwen-plus/qwen-flash/qwen-turbo
// 都正确返回标准 OpenAI 兼容格式（含 choices[0].message.content），因此这里固定使用
// qwen-plus，兼顾效果与协议兼容性。
const QWEN_MODEL = 'qwen-plus';

function mergeMeasuredFormattingRules(aiRules: FormattingRules | null, measuredRules: FormattingRules): FormattingRules {
  const merge = (base: unknown, exact: unknown): unknown => {
    if (!base || typeof base !== 'object' || Array.isArray(base)
      || !exact || typeof exact !== 'object' || Array.isArray(exact)) return exact ?? base;
    const output: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [key, value] of Object.entries(exact as Record<string, unknown>)) {
      output[key] = merge(output[key], value);
    }
    return output;
  };
  return merge(aiRules || {}, measuredRules) as FormattingRules;
}

async function applyRecognizedRulesPreservingObjects(
  userFile: File,
  recognizedData: TemplateContentData,
  rules: FormattingRules,
  description: string,
): Promise<Blob> {
  // Build a DOCX style specimen from the measured LaTeX/PDF rules, then use the
  // normal template mapper so the user's original drawings, tables and equations
  // remain in their original OOXML package.
  const specimen = await createFormattedDocumentFromContent(
    {
      title: 'Sample Document Title',
      authors: [{ name: 'First Author', affiliation: 'Department, University' }],
      abstract: 'This paragraph is a sample abstract used only to materialize the detected template style.',
      keywords: ['keyword one', 'keyword two'],
      sections: [
        { level: 1, title: 'FIRST LEVEL HEADING', content: 'A sample body paragraph for the detected document style.' },
        { level: 2, title: 'Second Level Heading', content: 'A second sample body paragraph.' },
        { level: 3, title: 'Third Level Heading', content: 'A third sample body paragraph.' },
      ],
      references: ['[1] A. Author, Sample reference entry, 2026.'],
    },
    rules,
    description,
    'recognized-template.docx',
  );
  const specimenFile = new File([specimen], 'recognized-template.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  return generateFromTemplatePreservingFormat(specimenFile, userFile, recognizedData, {
    exactTemplateStyles: true,
  });
}

// 参考文献不再交给 AI 识别（见下方 parseReferenceEntries 的说明），
// 所以这里的提示词和返回结构里都不再包含 references 字段。
const SYSTEM_PROMPT = `你是一个专业的学术文档解析器。请将用户提供的文档纯文本（正文部分，不含参考文献列表）转换为结构化 JSON：

{
  "title": "文档标题",
  "authors": ["作者1", "作者2"],
  "authorDetails": [{"name":"作者姓名", "affiliationLines":["院系", "机构"], "city":"城市,国家", "email":"邮箱或ORCID"}],
  "abstract": "摘要内容",
  "keywords": ["关键词1", "关键词2"],
  "sections": [{"level": 1, "title": "章节标题", "content": "章节内容"}]
}

注意：
1. 只返回 JSON，不要添加任何说明文字或客套话
2. 只提取文档中真实存在的内容，不要编造、扩写或补充任何原文没有的信息
3. 章节内容只包含该章节下的正文文本，不要包含子章节标题
4. authorDetails 必须按作者分组，只收录原文实际存在的院系、机构、城市和邮箱，不得编造
5. 如果某字段不存在，返回空字符串或空数组`;

// 单次 AI 请求能安全处理的原文长度上限。真实论文全文很容易超过这个长度，
// 超出部分绝不能被静默丢弃（之前 substring(0, 12000) 的做法会导致后半部分
// 章节和参考文献直接消失），因此长文档会走分块识别 + 合并的路径。
const SINGLE_CALL_TEXT_LIMIT = 12000;

/**
 * 参考文献列表是高度结构化的文本（每条都以 [数字] 或 数字. 开头），
 * 交给 AI 按 12000 字符分块识别时，某一条参考文献很容易被切在两个块的
 * 边界中间，导致前后两块各识别出半条、AI 又各自"补全"成完整条目，
 * 最终合并后出现数量翻倍或内容重复错位（真实案例：34 条被识别成 51 条）。
 * 因此参考文献改用确定性规则单独解析，不再经过 AI，从根源上消除幻觉。
 */
function splitBodyAndReferences(text: string): { bodyText: string; referencesText: string | null } {
  // 兼容 "5. REFERENCES"、"Reference:"、中文标题及 Word 导出的不规则空白。
  const headingPattern = /^[ \t]*(?:(?:\d+(?:\.\d+)*\.?|[IVX]+\.?)\s+)?(?:references?|bibliography|参考文献)\s*[:：]?[ \t]*$/im;
  const match = headingPattern.exec(text);

  if (match) {
    return {
      bodyText: text.slice(0, match.index),
      referencesText: text.slice(match.index + match[0].length),
    };
  }

  // 有些文档没有 References 标题，但参考文献从独占段落的 [1] 开始。
  const numberedStart = Array.from(text.matchAll(/(?:^|\n)\s*\[1\]\s+/gm))
    .find(candidate => (candidate.index || 0) > text.length * 0.5);
  if (numberedStart?.index !== undefined) {
    return {
      bodyText: text.slice(0, numberedStart.index),
      referencesText: text.slice(numberedStart.index),
    };
  }

  return { bodyText: text, referencesText: null };
}

/**
 * 将参考文献区块的纯文本解析为逐条列表。
 * 按空行切分为段落，每个新条目必须以 [数字] 或 数字. 开头；
 * 不以编号开头的段落视为上一条目的续行（换行导致的同一条参考文献被拆开）。
 */
function parseReferenceEntries(referencesText: string): string[] {
  const numberingPattern = /^\s*(?:\[\d+\]|\d+\.)\s*/;
  const normalizedText = referencesText.replace(/\r\n?/g, '\n').trim();
  const entryStarts = Array.from(normalizedText.matchAll(/(?:^|\n)\s*(?:\[\d+\]|\d+\.)\s+/gm));

  if (entryStarts.length > 0) {
    return entryStarts.map((start, index) => {
      const from = (start.index || 0) + (start[0].startsWith('\n') ? 1 : 0);
      const to = index + 1 < entryStarts.length ? entryStarts[index + 1].index! : normalizedText.length;
      return normalizedText.slice(from, to).replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
  }

  const paragraphs = normalizedText
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const entries: string[] = [];
  for (const paragraph of paragraphs) {
    if (numberingPattern.test(paragraph)) {
      entries.push(paragraph);
    } else if (entries.length > 0) {
      entries[entries.length - 1] += ' ' + paragraph;
    }
    // 标题之后、第一条编号之前出现的非编号文本（几乎不会发生）直接丢弃
  }

  return entries.length > 0 ? entries : paragraphs;
}

function normalizeReferenceStyle(
  data: TemplateContentData,
  order: 'numeric' | 'author-year',
): TemplateContentData {
  const entries = (data.references || [])
    .map(entry => entry.replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const references = order === 'numeric'
    ? entries.map((entry, index) => `[${index + 1}] ${entry}`)
    : [...entries].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }));

  return { ...data, references };
}

function decodeWordXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function topLevelWordParagraphs(documentXml: string): string[] {
  const body = documentXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i)?.[1] || '';
  return getTopLevelBodyElements(body)
    .filter(element => element.tag === 'p')
    .map(element => element.xml);
}

/**
 * 直接从 DOCX XML 读取参考文献段落。该路径保留 Word 的真实段落边界，
 * 不受 Mammoth 空行合并、样式名称或分页符影响。
 */
async function extractReferencesFromDocx(fileBuffer: Buffer): Promise<string[]> {
  try {
    const zip = await JSZip.loadAsync(fileBuffer);
    const documentXml = await zip.file('word/document.xml')?.async('text');
    if (!documentXml) return [];

    const paragraphs = topLevelWordParagraphs(documentXml)
      .map(xml => {
        const text = Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi))
          .map(token => decodeWordXml(token[1]))
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        return text;
      })
      .filter(Boolean);

    const headingPattern = /^(?:(?:\d+(?:\.\d+)*\.?|[IVX]+\.?)\s+)?(?:references?|bibliography|参考文献)\s*[:：]?$/i;
    const headingIndex = paragraphs.findIndex(paragraph => headingPattern.test(paragraph));
    let referenceParagraphs = headingIndex >= 0 ? paragraphs.slice(headingIndex + 1) : [];

    if (referenceParagraphs.length === 0) {
      const searchStart = Math.floor(paragraphs.length * 0.5);
      const firstNumberedReference = paragraphs.findIndex(
        (paragraph, index) => index >= searchStart && /^\s*\[1\]\s+/.test(paragraph)
      );
      if (firstNumberedReference >= 0) referenceParagraphs = paragraphs.slice(firstNumberedReference);
    }

    if (referenceParagraphs.length === 0) return [];

    const numberedEntries: string[] = [];
    for (const paragraph of referenceParagraphs) {
      if (/^\s*(?:\[\d+\]|\d+\.)\s+/.test(paragraph)) {
        numberedEntries.push(paragraph);
      } else if (numberedEntries.length > 0) {
        numberedEntries[numberedEntries.length - 1] += ` ${paragraph}`;
      }
    }

    // 编号格式优先；APA 等无编号格式则按 Word 原始段落逐条保留。
    return numberedEntries.length > 0 ? numberedEntries : referenceParagraphs;
  } catch (error) {
    console.warn('⚠️ DOCX XML 参考文献解析失败，回退纯文本规则:', error);
    return [];
  }
}

async function recognizeChunk(text: string): Promise<TemplateContentData | null> {
  try {
    const completion = await openai.chat.completions.create({
      model: QWEN_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: text },
      ],
      temperature: 0.1,
      max_tokens: 8000,
      response_format: { type: 'json_object' },
    });

    const result = completion.choices[0].message.content;
    if (!result) return null;
    return JSON.parse(result) as TemplateContentData;
  } catch (error) {
    console.error('❌ AI 识别失败:', error);
    return null;
  }
}

/**
 * 按空行边界切分长文本，尽量在段落之间断开，不打断单个段落内部
 */
function splitTextIntoChunks(text: string, maxChunkSize: number): string[] {
  const paragraphs = text.split(/\n\s*\n/);
  const chunks: string[] = [];
  let current = '';

  for (const paragraph of paragraphs) {
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length > maxChunkSize && current) {
      chunks.push(current);
      current = paragraph;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);

  return chunks;
}

/**
 * 识别正文部分（不含参考文献）。文本超过单次调用上限时，按段落边界切块
 * 分别识别，首块提供标题/作者/摘要/关键词，其余块只贡献章节，最后合并，
 * 确保长文档不会因为截断而丢失后半部分内容。
 */
async function recognizeWithAI(text: string): Promise<TemplateContentData | null> {
  console.log('🤖 调用 AI 识别文档结构，正文长度:', text.length);

  if (text.length <= SINGLE_CALL_TEXT_LIMIT) {
    return recognizeChunk(text);
  }

  console.log('📚 正文超过单次调用上限，按分块识别后合并...');
  const chunks = splitTextIntoChunks(text, SINGLE_CALL_TEXT_LIMIT);
  console.log(`   共切分为 ${chunks.length} 块`);

  const merged: TemplateContentData = {
    title: '',
    authors: [],
    authorDetails: [],
    abstract: '',
    keywords: [],
    sections: [],
    references: [],
  };

  // Long papers previously sent every chunk to Qwen one after another. On a
  // deployment that could consume the complete function duration and leave the
  // browser apparently parked at 92%. A small worker pool keeps the ordering
  // deterministic while reducing total wall-clock time.
  const chunkResults = new Array<TemplateContentData | null>(chunks.length).fill(null);
  let nextChunk = 0;
  const worker = async () => {
    while (nextChunk < chunks.length) {
      const i = nextChunk++;
      console.log(`   识别第 ${i + 1}/${chunks.length} 块，长度: ${chunks[i].length}`);
      chunkResults[i] = await recognizeChunk(chunks[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, () => worker()));

  for (let i = 0; i < chunks.length; i++) {
    const chunkResult = chunkResults[i];
    if (!chunkResult) {
      console.warn(`   ⚠️ 第 ${i + 1} 块识别失败，跳过`);
      continue;
    }

    if (i === 0) {
      merged.title = chunkResult.title || '';
      merged.authors = chunkResult.authors || [];
      merged.authorDetails = chunkResult.authorDetails || [];
      merged.abstract = chunkResult.abstract || '';
      merged.keywords = chunkResult.keywords || [];
    }
    if (Array.isArray(chunkResult.sections)) {
      merged.sections.push(...chunkResult.sections);
    }
  }

  return merged;
}

function compactRecognizedData(data: TemplateContentData): TemplateContentData {
  return {
    ...data,
    // The full section bodies already exist in the generated DOCX. Sending
    // them again inside JSON can double the response size on Vercel.
    sections: (data.sections || []).map(section => ({ ...section, content: '' })),
  };
}

async function createDocxStreamResponse(
  blob: Blob,
  metadata: Record<string, unknown>,
): Promise<Response> {
  const encoder = new TextEncoder();
  const metadataBytes = encoder.encode(JSON.stringify({ ...metadata, success: true }));
  const prefix = new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0, metadataBytes.byteLength, false);
  const documentBytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 64 * 1024;
  let offset = 0;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(prefix);
      controller.enqueue(metadataBytes);
    },
    pull(controller) {
      if (offset >= documentBytes.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(documentBytes.byteLength, offset + chunkSize);
      controller.enqueue(documentBytes.subarray(offset, end));
      offset = end;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.stylegpt.document-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function correctWithAI(
  originalText: string,
  currentData: TemplateContentData,
  issues: string[]
): Promise<TemplateContentData | null> {
  try {
    console.log('🔄 进行第二轮修正，问题数:', issues.length);
    const correctionPrompt = buildCorrectionPrompt(originalText, currentData, issues);
    const completion = await openai.chat.completions.create({
      model: QWEN_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: correctionPrompt },
      ],
      temperature: 0.1,
      max_tokens: 8000,
      response_format: { type: 'json_object' },
    });

    const result = completion.choices[0].message.content;
    if (!result) return null;
    return JSON.parse(result) as TemplateContentData;
  } catch (error) {
    console.error('❌ 修正失败:', error);
    return null;
  }
}

/**
 * 提取纯文本并跑「参考文献规则解析 + 正文 AI 识别 → 验证 → 至多一轮修正 →
 * 默认值填充」的循环工程验证
 */
async function extractAndRecognize(file: File): Promise<TemplateContentData> {
  const arrayBuffer = await file.arrayBuffer();
  const fileBuffer = Buffer.from(arrayBuffer);
  const { value: plainText } = await mammoth.extractRawText({ buffer: fileBuffer });

  if (!plainText || plainText.trim().length < 50) {
    throw new Error('文档内容过少或无法提取文本');
  }

  const { bodyText, referencesText } = splitBodyAndReferences(plainText);
  const xmlReferences = await extractReferencesFromDocx(fileBuffer);
  const references = xmlReferences.length > 0
    ? xmlReferences
    : referencesText ? parseReferenceEntries(referencesText) : [];
  console.log('📚 规则解析参考文献数量:', references.length);

  let data = await recognizeWithAI(bodyText);
  if (!data) {
    throw new Error('智能识别暂时不可用，请稍后重试');
  }
  data.references = references;

  let validation = validateDocumentData(data);
  console.log('🔍 第一轮验证结果:', validation);

  if (!validation.isValid) {
    const corrected = await correctWithAI(bodyText, data, validation.issues);
    if (corrected) {
      data = corrected;
      data.references = references; // 修正只针对标题/作者/章节，参考文献始终保持规则解析结果
      validation = validateDocumentData(data);
      console.log('🔍 第二轮验证结果:', validation);
    }
  }

  if (!validation.isValid) {
    console.warn('⚠️ 仍有问题，使用默认值填充关键字段');
    data = fillDefaultValues(data, file.name) as unknown as TemplateContentData;
    data.references = references;
  }

  return data;
}

function isMissingAcademicMetadata(value: string | undefined): boolean {
  return !value?.trim() || /^(?:摘要待补充|abstract\s*(?:missing|pending)?|n\/?a)$/i.test(value.trim());
}

/** The selected conference template requires one abstract and one Keywords block. */
async function completeConferenceRequiredContent(
  data: TemplateContentData,
  standardLabel = 'IEEE',
): Promise<TemplateContentData> {
  const cleanedSections = (data.sections || []).filter(section =>
    !/^(?:CCS CONCEPTS|ACM Reference Format|Additional Key Words and Phrases|General Terms|Categories and Subject Descriptors)$/i.test(section.title.trim())
  );
  const needsAbstract = isMissingAcademicMetadata(data.abstract);
  const needsKeywords = !Array.isArray(data.keywords) || data.keywords.length === 0;
  if (!needsAbstract && !needsKeywords) return { ...data, sections: cleanedSections };

  const source = cleanedSections.map(section => `${section.title}\n${section.content}`).join('\n\n').slice(0, 14000);
  try {
    const completion = await openai.chat.completions.create({
      model: QWEN_MODEL,
      messages: [
        {
          role: 'system',
          content: `你是 ${standardLabel} 论文编辑。只根据给定论文的真实内容生成结构化 JSON，不得编造数据、结果或结论。摘要为 120-200 个英文单词，关键词为 4-6 个。只返回 {"abstract":"...","keywords":["..."]}。`,
        },
        { role: 'user', content: `Title: ${data.title}\n\nPaper content:\n${source}` },
      ],
      temperature: 0.1,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
    });
    const generated = JSON.parse(completion.choices[0].message.content || '{}');
    return {
      ...data,
      sections: cleanedSections,
      abstract: needsAbstract && typeof generated.abstract === 'string' ? generated.abstract.trim() : data.abstract,
      keywords: needsKeywords && Array.isArray(generated.keywords) ? generated.keywords.map(String).filter(Boolean).slice(0, 6) : data.keywords,
    };
  } catch (error) {
    console.warn(`⚠️ ${standardLabel} 摘要/关键词补全失败，保留可用的原文元数据:`, error);
    return { ...data, sections: cleanedSections };
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const templateFile = formData.get('templateFile') as File | null;
    const template = formData.get('template') as string | null;
    const formatDescription = formData.get('formatDescription') as string | null;
    const templateRulesJson = formData.get('templateRules') as string | null;
    let recognizedTemplateRules: FormattingRules | null = null;
    if (templateRulesJson) {
      try {
        recognizedTemplateRules = normalizeFormattingRules(JSON.parse(templateRulesJson));
      } catch {
        return NextResponse.json({ error: '保存的模板识别规则无效，请重新上传模板识别' }, { status: 400 });
      }
    }
    const formattingRules = normalizeFormattingRules(
      recognizedTemplateRules || parseFormatDescription(formatDescription || '')
    );

    if (!file) {
      return NextResponse.json({ error: '请选择要排版的文档文件' }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.docx')) {
      return NextResponse.json({ error: '目前仅支持 .docx 格式的文档' }, { status: 400 });
    }

    const processId = crypto.randomUUID();
    console.log('📄 处理文件:', file.name, '模板文件:', templateFile?.name || '无');

    if (template === 'ieee-conference' && !templateFile) {
      const recognizedData = await completeConferenceRequiredContent(await extractAndRecognize(file), 'IEEE');
      const docBlob = await applyIEEEConferenceFormattingToDocx(file, recognizedData);
      const quality = await runDocxFormatLoop(docBlob, IEEE_CONFERENCE_RULES, { allowCorrection: false });
      return createDocxStreamResponse(quality.blob, {
        processId,
        fileName: file.name.replace(/\.[^/.]+$/, '') + '_IEEE_conference.docx',
        mode: 'ieee-system-template',
        recognizedData: compactRecognizedData(recognizedData),
        formattingInstructions: formattingRulesToInstructions(IEEE_CONFERENCE_RULES),
        qualityReport: quality.report,
        message: '已一键套用系统内置 IEEE Conference Word 模板，并保留原文图片、表格与公式',
      });
    }

    if (template === 'icee' && !templateFile) {
      const recognizedData = normalizeReferenceStyle(await completeConferenceRequiredContent(
        await extractAndRecognize(file),
        'ICEE / ICCE 2026',
      ), 'author-year');
      const docBlob = await applyICEESubmissionFormattingToDocx(file, recognizedData);
      const quality = await runDocxFormatLoop(docBlob, ICEE_SUBMISSION_RULES, { allowCorrection: false });
      return createDocxStreamResponse(quality.blob, {
        processId,
        fileName: file.name.replace(/\.[^/.]+$/, '') + '_ICEE_ICCE2026.docx',
        mode: 'icee-system-template',
        recognizedData: compactRecognizedData(recognizedData),
        formattingInstructions: formattingRulesToInstructions(ICEE_SUBMISSION_RULES),
        qualityReport: quality.report,
        message: '已套用 ICEE / ICCE 2026 官方 Word 作者指南：A4 单栏、Arial/Times 字体体系、摘要双侧缩进、运行式三级标题及作者年份参考文献',
      });
    }

    if (template === 'iceel' && !templateFile) {
      const recognizedData = normalizeReferenceStyle(await completeConferenceRequiredContent(
        await extractAndRecognize(file),
        'ICEEL/ACM',
      ), 'numeric');
      const docBlob = await applyICEELSubmissionFormattingToDocx(file, recognizedData);
      const quality = await runDocxFormatLoop(docBlob, ICEEL_SUBMISSION_RULES, { allowCorrection: false });
      return createDocxStreamResponse(quality.blob, {
        processId,
        fileName: file.name.replace(/\.[^/.]+$/, '') + '_ICEEL_submission.docx',
        mode: 'iceel-system-template',
        recognizedData: compactRecognizedData(recognizedData),
        formattingInstructions: formattingRulesToInstructions(ICEEL_SUBMISSION_RULES),
        qualityReport: quality.report,
        message: '已一键套用 ICEEL 官方 ACM Word 投稿模板的真实命名样式，并保留原文图片、表格、公式及其他 Word 对象',
      });
    }

    if (template === 'gccce-en' && !templateFile) {
      const recognizedData = normalizeReferenceStyle(await extractAndRecognize(file), 'author-year');
      const docBlob = await applyGCCCEFormattingToDocx(file, recognizedData);
      const quality = await runDocxFormatLoop(docBlob, GCCCE_EN_RULES, { allowCorrection: false });
      return createDocxStreamResponse(quality.blob, {
        processId,
        fileName: file.name.replace(/\.[^/.]+$/, '') + '_GCCCE2026_EN.docx',
        mode: 'gccce-en-system-template',
        recognizedData: compactRecognizedData(recognizedData),
        formattingInstructions: formattingRulesToInstructions(GCCCE_EN_RULES),
        qualityReport: quality.report,
        message: '已套用 GCCCE 2026 English 官方 Word 模板：A4、四边 2 cm、43 行页面网格、GCCCE2026 页眉及英文 Times 字体体系。已按双盲投稿模式移除作者区和致谢；提交前仍须人工检查自引、资助信息及其他身份线索。',
      });
    }

    if (templateFile) {
      const templateName = templateFile.name.toLowerCase();
      const extension = templateName.split('.').pop() || '';
      if (!['docx', 'zip', 'tex', 'tes', 'cls', 'pdf'].includes(extension)) {
        return NextResponse.json(
          { error: '模板文件支持 .docx、LaTeX .zip、.tex/.tes、.cls 或 .pdf 格式' },
          { status: 400 }
        );
      }
      let recognizedData = await extractAndRecognize(file);
      let templateFormattingRules;
      let docBlob: Blob;
      let mode: string;
      let message: string;

      if (extension === 'docx') {
        console.log('✨ 复制 Word 模板样式到原文，保留原文图片、表格与公式');
        // 每次处理都重新读取 Word XML，不能沿用可能误判的旧 AI 分栏/边距。
        const measuredRules = await analyzeTemplateFormatting(templateFile);
        templateFormattingRules = normalizeFormattingRules(
          mergeMeasuredFormattingRules(recognizedTemplateRules, measuredRules)
        );
        docBlob = await generateFromTemplatePreservingFormat(templateFile, file, recognizedData, {
          exactTemplateStyles: true,
        });
        mode = 'exact-template-styles-content-preserved';
        message = '已安装模板的原始 Word 样式表并重新实测页面与分栏，再映射到原文；图片、表格、公式和其他 Word 对象保持不变';
      } else {
        const isLatexSource = ['zip', 'tex', 'tes', 'cls'].includes(extension);
        const latexProject = extension === 'zip' ? await readLatexProject(templateFile) : null;
        const templateText = latexProject?.combinedSource || (isLatexSource ? await templateFile.text() : '');
        if (isLatexSource) {
          const measuredLatex = analyzeLatexFormatting(templateText, latexProject?.mainFile || templateFile.name);
          templateFormattingRules = normalizeFormattingRules(
            mergeMeasuredFormattingRules(recognizedTemplateRules, measuredLatex.rules)
          );
        }
        const isIEEEConference = /ieee/i.test(templateName) || /\\documentclass\s*\[conference\]\s*\{IEEEtran\}/i.test(templateText) || /IEEEtran/i.test(templateText);
        if (isIEEEConference) {
          recognizedData = await completeConferenceRequiredContent(recognizedData, 'IEEE');
          console.log('✨ 使用 IEEEtran conference 确定性 Word 样式，保留原文完整对象');
          templateFormattingRules = IEEE_CONFERENCE_RULES;
          docBlob = await applyIEEEConferenceFormattingToDocx(file, recognizedData);
          mode = 'ieee-latex-reference-to-word';
          message = '已按 IEEEtran conference 确定性样式生成 Word，并保留原文图片、表格与公式';
        } else {
          if (!templateFormattingRules && !recognizedTemplateRules) {
            return NextResponse.json({ error: '该 LaTeX/PDF 模板尚无格式识别结果，请返回上传页重新上传并等待 AI 识别完成' }, { status: 400 });
          }
          console.log(isLatexSource ? '✨ 按 LaTeX 代码实测规则生成 Word' : '✨ 按 Qwen 识别出的 PDF 规则生成 Word');
          templateFormattingRules = normalizeFormattingRules(templateFormattingRules || recognizedTemplateRules);
          docBlob = await applyRecognizedRulesPreservingObjects(
            file,
            recognizedData,
            templateFormattingRules,
            formatDescription || `从 ${templateFile.name} 自动识别的格式规则`,
          );
          mode = isLatexSource ? 'deterministic-latex-rules-content-preserved' : 'ai-recognized-reference-template';
          message = isLatexSource
            ? `已确定性解析 LaTeX${latexProject ? ` 工程（主文件 ${latexProject.mainFile}）` : ''}的 documentclass、geometry、分栏、字号、行距和段落命令，并保留原文图片、表格与公式`
            : '已按 Qwen 从 PDF 参考模板中识别的规则排版，并保留原文图片、表格与公式';
        }
      }
      const quality = await runDocxFormatLoop(docBlob, templateFormattingRules, { allowCorrection: extension !== 'docx' });
      docBlob = quality.blob;
      return createDocxStreamResponse(docBlob, {
        processId,
        fileName: file.name.replace(/\.[^/.]+$/, '') + '_formatted.docx',
        mode,
        recognizedData: compactRecognizedData(recognizedData),
        formattingInstructions: formattingRulesToInstructions(templateFormattingRules),
        qualityReport: quality.report,
        message,
      });
    }

    // 没有上传会议模板时，才允许走 AI 结构识别与默认样式生成。
    const recognizedData = await extractAndRecognize(file);
    console.log('✅ 识别完成:', {
      标题: recognizedData.title?.substring(0, 30),
      作者数量: recognizedData.authors?.length || 0,
      章节数量: recognizedData.sections?.length || 0,
      参考文献数量: recognizedData.references?.length || 0,
    });

    console.log('📄 无模板文件，按用户自然语言要求生成文档');
    const docBlob = await createFormattedDocumentFromContent(
      {
        ...recognizedData,
        authors: (recognizedData.authors || []).map(author => ({ name: typeof author === 'string' ? author : String(author) })),
      },
      formattingRules,
      formatDescription || '智能文档排版',
      file.name.replace(/\.[^/.]+$/, '') + '_formatted.docx',
    );
    const quality = await runDocxFormatLoop(docBlob, formattingRules);
    return createDocxStreamResponse(quality.blob, {
      processId,
      fileName: file.name.replace(/\.[^/.]+$/, '') + '_formatted.docx',
      mode: 'default-styled',
      recognizedData: compactRecognizedData(recognizedData),
      formattingInstructions: formattingRulesToInstructions(formattingRules),
      qualityReport: quality.report,
    });
  } catch (error) {
    console.error('❌ 处理失败:', error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : '文档处理失败',
        details: error instanceof Error ? error.message : '未知错误',
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    features: ['AI智能识别', '循环工程验证', '模板格式保留'],
    timestamp: new Date().toISOString(),
  });
}
