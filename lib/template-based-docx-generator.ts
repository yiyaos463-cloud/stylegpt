/**
 * Content-preserving conference-template mapper.
 *
 * The user document is always the output package. We never extract/rebuild its
 * content, so paragraphs, tables, drawings, fields, hyperlinks, notes and their
 * order remain intact. Conference styles are imported under private IDs and
 * applied to top-level body paragraphs. In exact-template mode, table-cell
 * paragraphs also receive the template's TableHead/TableCell styles while the
 * table structure itself remains untouched.
 */
import JSZip from 'jszip';
import type { TemplateContentData } from './template-style-generator';
import { makeDocxDirectlyEditable } from './docx-editability';

export type TemplateRole =
  | 'title'
  | 'titleSecondary'
  | 'authors'
  | 'affiliation'
  | 'abstract'
  | 'abstractZh'
  | 'abstractEn'
  | 'keywords'
  | 'keywordsZh'
  | 'keywordsEn'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'postHeadBody'
  | 'tableCaption'
  | 'figureCaption'
  | 'tableHead'
  | 'tableCell'
  | 'image'
  | 'list'
  | 'equation'
  | 'referenceHeading'
  | 'references'
  | 'body';

type Role = TemplateRole;

interface ParagraphSample {
  xml: string;
  text: string;
  styleId: string;
  role: Role;
}

interface StyleDefinition {
  basedOn: string;
  pPr: string;
  rPr: string;
}

interface TemplateFormatContext {
  styleIds: Set<string>;
  styles: Map<string, StyleDefinition>;
  defaultPPr: string;
  defaultRPr: string;
  themeFonts: Map<string, string>;
  stylePrefix: string;
  exactTemplateStyles: boolean;
}

export interface TemplateMappingOptions {
  /** Use the official template style IDs/names instead of private imported IDs. */
  exactTemplateStyles?: boolean;
  /** Remove all header/footer references and first-page header/footer switching. */
  removeHeadersAndFooters?: boolean;
  /** Override final page geometry with a verified OOXML fragment. */
  pageGeometry?: string;
  /** Force semantic roles to use verified template style IDs. */
  roleStyleIds?: Partial<Record<TemplateRole, string>>;
  /** Extra derived styles used only when the official file encodes a role via direct formatting. */
  additionalStylesXml?: string;
  /** Apply required capitalization without altering paragraph structure. */
  uppercaseRoles?: TemplateRole[];
  /** Merge level-three headings into the first sentence of the following paragraph. */
  runInHeading3?: boolean;
  /** Normalize the visible reference list without sending it back through AI. */
  referenceOrder?: 'numeric' | 'author-year';
  /** Center tables and apply a strong outer border with restrained inner rules. */
  minimalTableBorders?: boolean;
  /** Treat the second front-matter paragraph as a translated secondary title. */
  bilingualTitles?: boolean;
}

const STYLE_PREFIX = 'StyleGPTTemplate_';
const EXACT_NAMED_STYLE_IDS = new Set([
  'FigureCaption', 'Image', 'Head1', 'Head2', 'Head3', 'Head3old', 'Head4',
  'Para', 'PostHeadPara', 'ParaContinue', 'Abstract', 'Affiliation',
  'Titledocument', 'Authors', 'AuthNotes', 'KeyWordHead', 'KeyWords',
  'CCSHead', 'CCSDescription', 'ACMRefHead', 'ACMRef', 'ReferenceHead',
  'Bibentry', 'AckHead', 'AckPara', 'AppendixH1', 'AppendixH2', 'AppendixH3',
  'Statements', 'DisplayFormula', 'DisplayFormulaUnnum', 'TableCaption',
  'TableCell', 'TableFootnote', 'Algorithm', 'AlgorithmCaption', 'Extract',
  'ShortTitle', 'ComputerCode', 'Paper-Title',
]);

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

function transformParagraphText(xml: string, transform: (value: string) => string): string {
  return xml.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/gi, (_whole, open: string, value: string, close: string) => {
    return `${open}${encodeXml(transform(decodeXml(value)))}${close}`;
  });
}

function paragraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi))
    .map(match => decodeXml(match[1]))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function paragraphStyleId(xml: string): string {
  return xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"[^>]*\/?\s*>/i)?.[1] || '';
}

function roleForParagraph(xml: string, text: string, index: number): Role {
  const style = paragraphStyleId(xml).toLowerCase();
  const value = text.replace(/\s+/g, ' ').trim();
  const outline = Number(xml.match(/<w:outlineLvl\b[^>]*w:val="(\d+)"/i)?.[1] ?? -1);

  if (/tablecaption|表题/.test(style) || /^(?:table|表)\s*[\d一二三四五六七八九十]+/i.test(value)) return 'tableCaption';
  if (/figurecaption|图题/.test(style) || /^(?:figure|fig\.?|图)\s*[\d一二三四五六七八九十]+/i.test(value)) return 'figureCaption';
  if (/tablehead/.test(style)) return 'tableHead';
  if (/tablecell/.test(style)) return 'tableCell';
  if (/^image$/i.test(style) || /<w:(?:drawing|pict)\b/i.test(xml)) return 'image';
  if (/equation|formula/.test(style) || /<m:oMath(?:Para)?\b/i.test(xml)) return 'equation';
  if (/listparagraph|list paragraph|list/.test(style) || /<w:numPr\b/i.test(xml)) return 'list';
  if (/postheadpara/.test(style)) return 'postHeadBody';
  if (/^【摘要】/.test(value) || /中文(?:摘要|關鍵詞)/.test(style) && !/关键词|關鍵詞/.test(value)) return 'abstractZh';
  if (/^【关键词】|^【關鍵詞】/.test(value)) return 'keywordsZh';
  if (/^abstract\s*:/i.test(value)) return 'abstractEn';
  if (/^keywords?\s*:/i.test(value)) return 'keywordsEn';
  if (/title|标题|题名/.test(style) && !/sub|副/.test(style)) return 'title';
  if (/affiliation|单位/.test(style) && value.length < 300) return 'affiliation';
  if (value.length < 240 && /\b(?:department|school|faculty|college|university|institute|laboratory|centre|center)\b/i.test(value)
    || /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(value)) return 'affiliation';
  if (/author|作者/.test(style) || /^(?:authors?|作者)(?:\s*[:：]|$)/i.test(value)) return 'authors';
  if (/keyword|关键词|索引词/.test(style) || /^(?:keywords?|关键词|索引词)\s*[:：—-]/i.test(value)) return 'keywords';
  if (/abstract|摘要/.test(style) || /^(?:abstract|摘要)(?:\s*[:：—-]|\s*$)/i.test(value)) return 'abstract';
  if (/reference|bibliography|参考文献/.test(style) || /^(?:\d+[.、]?\s*)?(?:references?|bibliography|参考文献)\s*[:：]?$/i.test(value)) return 'references';
  if (/heading\s*3|heading3|head3|标题\s*3|三级/.test(style) || outline === 2) return 'heading3';
  if (/heading\s*2|heading2|head2|标题\s*2|二级/.test(style) || outline === 1) return 'heading2';
  if (/heading|标题|head\s*1/.test(style) || outline === 0) return 'heading1';
  const headingText = value
    // A Roman numeral counts as numbering only when followed by punctuation or
    // whitespace. Otherwise the I/L/C in Introduction/Literature/Conclusion
    // would be incorrectly stripped.
    .replace(/^(?:\d+(?:\.\d+)*|[IVXLC]+|[一二三四五六七八九十]+)(?:[.、：:]|\s)+\s*/i, '')
    .replace(/[.。:：]\s*$/, '')
    .trim();
  if (/^(?:data collection(?: and | & )?analysis|data analysis|participants?|sample|instruments?|measures?|procedure|research questions?|hypotheses|theoretical framework)$/i.test(headingText)) return 'heading2';
  if (/^(?:introduction|background|literature review|related work|methodology|methods?|research design|results?|findings?|discussion|conclusions?|implications|limitations?|acknowledg(?:e)?ments?|authors?[’']? background|简介|引言|背景|文献综述|相关研究|研究方法|方法|研究设计|数据收集与分析|结果|研究发现|讨论|结论|启示|局限性|致谢)$/i.test(headingText)) return 'heading1';
  if (/^\d+\.\d+\.\d+(?:\.\d+)*\s+/.test(value) && value.length < 180) return 'heading3';
  if (/^\d+\.\d+\s+/.test(value) && value.length < 180) return 'heading2';
  if (/^(?:\d+[.、]?|[IVX]+[.、]|[一二三四五六七八九十]+[、.])\s*\S+/i.test(value) && value.length < 180) return 'heading1';
  if (index === 0 && value.length > 0 && value.length < 300) return 'title';
  return 'body';
}

function normalizedText(value: string): string {
  return value.replace(/^[\d.、\s]+/, '').replace(/\s+/g, ' ').replace(/[：:。.]$/, '').trim().toLowerCase();
}

function roleFromRecognizedContent(text: string, content?: TemplateContentData): Role | undefined {
  const labelled = text.trim();
  if (/^【摘要】/.test(labelled)) return 'abstractZh';
  if (/^【关键词】|^【關鍵詞】/.test(labelled)) return 'keywordsZh';
  if (/^abstract\s*:/i.test(labelled)) return 'abstractEn';
  if (/^keywords?\s*:/i.test(labelled)) return 'keywordsEn';
  if (!content) return undefined;
  const value = normalizedText(text);
  if (!value) return undefined;
  if (normalizedText(content.title || '') === value) return 'title';
  const authorValues = (content.authors || []).map(normalizedText).filter(Boolean);
  const authorWordBudget = authorValues.join(' ').split(/\s+/).filter(Boolean).length + 4;
  const valueWordCount = value.split(/\s+/).filter(Boolean).length;
  if (authorValues.some(author => value === author || value.includes(author))
    && value.length < 160
    && valueWordCount <= authorWordBudget
    && !/[.!?。！？]\s*$/.test(text.trim())) return 'authors';
  const affiliationValues = (content.authorDetails || []).flatMap(detail => [
    ...(detail.affiliationLines || []),
    detail.city || '',
    detail.email || '',
  ]).map(normalizedText).filter(Boolean);
  if (affiliationValues.some(item => value === item || value.includes(item)) && value.length < 500) return 'affiliation';
  if (content.abstract && (normalizedText(content.abstract) === value || (value.length > 30 && normalizedText(content.abstract).includes(value)))) return 'abstract';
  const keywords = (content.keywords || []).map(normalizedText).filter(Boolean);
  const matchedKeywords = keywords.filter(keyword => value.includes(keyword));
  const keywordWordBudget = keywords.join(' ').split(/\s+/).filter(Boolean).length + 5;
  if (keywords.length >= 2
    && matchedKeywords.length >= 2
    && (/^(?:keywords?|关键词|索引词)\s*[:：—-]/i.test(text.trim())
      || (value.length < 250 && value.split(/\s+/).filter(Boolean).length <= keywordWordBudget))) return 'keywords';
  const section = (content.sections || []).find(item => normalizedText(item.title || '') === value);
  if (section) return section.level >= 3 ? 'heading3' : section.level === 2 ? 'heading2' : 'heading1';
  return undefined;
}

function parseSamples(documentXml: string): ParagraphSample[] {
  let frontMatter = true;
  let inAbstract = false;
  let contentIndex = 0;
  return Array.from(documentXml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi))
    .map(match => {
      const xml = match[0];
      const text = paragraphText(xml);
      if (!text && !/<w:(?:drawing|pict)\b/i.test(xml)) return { xml, text, styleId: paragraphStyleId(xml), role: 'body' as Role };
      let role = roleForParagraph(xml, text, contentIndex);
      if (contentIndex === 0 && role === 'body') role = 'title';
      if (role === 'abstract' || role === 'abstractZh' || role === 'abstractEn') inAbstract = true;
      else if (role === 'keywords' || role === 'keywordsZh' || role === 'keywordsEn') inAbstract = false;
      else if (role === 'heading1' || role === 'heading2' || role === 'heading3' || role === 'references') {
        frontMatter = false;
        inAbstract = false;
      } else if (inAbstract && role === 'body') role = 'abstract';
      else if (frontMatter && contentIndex > 0 && role === 'body') role = 'authors';
      contentIndex += 1;
      return { xml, text, styleId: paragraphStyleId(xml), role };
    })
    .filter(sample => sample.text.length > 0 || sample.role === 'image');
}

function formatSignature(sample: ParagraphSample): string {
  const pPr = sample.xml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '';
  const rPr = sample.xml.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i)?.[0] || '';
  return `${sample.styleId}|${pPr}|${rPr}`;
}

function chooseSamples(
  samples: ParagraphSample[],
  roleStyleIds: Partial<Record<Role, string>> = {},
): Record<Role, ParagraphSample> {
  if (samples.length === 0) throw new Error('模板中没有可识别的格式样例段落');
  const bodyCandidates = samples.filter(sample => sample.role === 'body');
  const counts = new Map<string, number>();
  for (const sample of bodyCandidates) counts.set(formatSignature(sample), (counts.get(formatSignature(sample)) || 0) + 1);
  const body = bodyCandidates
    .slice()
    .sort((a, b) => (counts.get(formatSignature(b)) || 0) - (counts.get(formatSignature(a)) || 0) || b.text.length - a.text.length)[0]
    || samples[0];
  const first = (role: Role) => samples.find(sample => sample.role === role);
  const after = (role: Role) => {
    const position = samples.findIndex(sample => sample.role === role);
    return position < 0 ? undefined : samples.slice(position + 1).find(sample => sample.role === 'body');
  };
  const chosen: Record<Role, ParagraphSample> = {
    title: first('title') || body,
    titleSecondary: first('titleSecondary') || first('title') || body,
    authors: first('authors') || body,
    affiliation: first('affiliation') || first('authors') || body,
    abstract: first('abstract') || body,
    abstractZh: first('abstractZh') || first('abstract') || body,
    abstractEn: first('abstractEn') || first('abstract') || body,
    keywords: first('keywords') || body,
    keywordsZh: first('keywordsZh') || first('keywords') || body,
    keywordsEn: first('keywordsEn') || first('keywords') || body,
    heading1: first('heading1') || body,
    heading2: first('heading2') || first('heading1') || body,
    heading3: first('heading3') || first('heading2') || first('heading1') || body,
    postHeadBody: first('postHeadBody') || after('heading1') || body,
    tableCaption: first('tableCaption') || body,
    figureCaption: first('figureCaption') || body,
    tableHead: first('tableHead') || body,
    tableCell: first('tableCell') || body,
    image: first('image') || body,
    list: first('list') || body,
    equation: first('equation') || body,
    referenceHeading: first('references') || first('heading1') || body,
    references: after('references') || body,
    body,
  };
  for (const [role, styleId] of Object.entries(roleStyleIds) as Array<[Role, string]>) {
    if (!styleId) continue;
    chosen[role] = {
      xml: `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr></w:p>`,
      text: '',
      styleId,
      role,
    };
  }
  return chosen;
}

function remapStyleReferences(xml: string, styleIds: Set<string>, prefix = STYLE_PREFIX): string {
  return xml.replace(
    /(<w:(?:pStyle|rStyle|tblStyle|basedOn|next|link)\b[^>]*w:val=")([^"]+)("[^>]*\/?\s*>)/gi,
    (whole, start: string, id: string, end: string) => styleIds.has(id) ? `${start}${prefix}${id}${end}` : whole
  );
}

function propertyInner(xml: string, tag: 'pPr' | 'rPr'): string {
  return xml.match(new RegExp(`<w:${tag}\\b[^>]*>([\\s\\S]*?)<\\/w:${tag}>`, 'i'))?.[1] || '';
}

function parseStyleDefinitions(stylesXml: string): Map<string, StyleDefinition> {
  const definitions = new Map<string, StyleDefinition>();
  for (const match of stylesXml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/gi)) {
    const style = match[0];
    const id = style.match(/\bw:styleId="([^"]+)"/i)?.[1];
    if (!id) continue;
    definitions.set(id, {
      basedOn: style.match(/<w:basedOn\b[^>]*w:val="([^"]+)"/i)?.[1] || '',
      pPr: propertyInner(style, 'pPr'),
      rPr: propertyInner(style, 'rPr'),
    });
  }
  return definitions;
}

function styleChainProperties(styleId: string, definitions: Map<string, StyleDefinition>, property: 'pPr' | 'rPr'): string {
  const visited = new Set<string>();
  const chain: StyleDefinition[] = [];
  let current = styleId;
  while (current && !visited.has(current)) {
    visited.add(current);
    const definition = definitions.get(current);
    if (!definition) break;
    chain.unshift(definition);
    current = definition.basedOn;
  }
  return chain.map(definition => definition[property]).join('');
}

function themeTypeface(section: string, kind: 'latin' | 'ea' | 'cs'): string {
  return section.match(new RegExp(`<a:${kind}\\b[^>]*typeface="([^"]*)"`, 'i'))?.[1] || '';
}

async function readThemeFonts(templateZip: JSZip): Promise<Map<string, string>> {
  const fonts = new Map<string, string>();
  const themePath = Object.keys(templateZip.files).find(path => /^word\/theme\/theme\d+\.xml$/i.test(path));
  if (!themePath) return fonts;
  const theme = await templateZip.file(themePath)?.async('text');
  if (!theme) return fonts;
  const major = theme.match(/<a:majorFont\b[^>]*>([\s\S]*?)<\/a:majorFont>/i)?.[1] || '';
  const minor = theme.match(/<a:minorFont\b[^>]*>([\s\S]*?)<\/a:minorFont>/i)?.[1] || '';
  const majorLatin = themeTypeface(major, 'latin');
  const minorLatin = themeTypeface(minor, 'latin');
  fonts.set('majorAscii', majorLatin);
  fonts.set('majorHAnsi', majorLatin);
  fonts.set('majorEastAsia', themeTypeface(major, 'ea') || majorLatin);
  fonts.set('majorBidi', themeTypeface(major, 'cs') || majorLatin);
  fonts.set('minorAscii', minorLatin);
  fonts.set('minorHAnsi', minorLatin);
  fonts.set('minorEastAsia', themeTypeface(minor, 'ea') || minorLatin);
  fonts.set('minorBidi', themeTypeface(minor, 'cs') || minorLatin);
  return fonts;
}

function materializeThemeFonts(xml: string, fonts: Map<string, string>): string {
  return xml.replace(/<w:rFonts\b([^>]*?)\/?\s*>/gi, (whole, rawAttributes: string) => {
    let attributes = rawAttributes;
    const mappings: Array<[string, string]> = [
      ['asciiTheme', 'ascii'],
      ['hAnsiTheme', 'hAnsi'],
      ['eastAsiaTheme', 'eastAsia'],
      ['cstheme', 'cs'],
    ];
    for (const [themeAttribute, concreteAttribute] of mappings) {
      const themeValue = attributes.match(new RegExp(`\\bw:${themeAttribute}="([^"]+)"`, 'i'))?.[1];
      attributes = attributes.replace(new RegExp(`\\s+w:${themeAttribute}="[^"]*"`, 'gi'), '');
      if (!themeValue || new RegExp(`\\bw:${concreteAttribute}=`, 'i').test(attributes)) continue;
      const font = fonts.get(themeValue);
      if (font) attributes += ` w:${concreteAttribute}="${font.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
    }
    return `<w:rFonts${attributes}/>`;
  });
}

async function buildFormatContext(templateZip: JSZip, styleIds: Set<string>, stylePrefix = STYLE_PREFIX): Promise<TemplateFormatContext> {
  const stylesXml = await templateZip.file('word/styles.xml')?.async('text') || '';
  return {
    styleIds,
    styles: parseStyleDefinitions(stylesXml),
    defaultPPr: stylesXml.match(/<w:pPrDefault\b[^>]*>[\s\S]*?<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>[\s\S]*?<\/w:pPrDefault>/i)?.[1] || '',
    defaultRPr: stylesXml.match(/<w:rPrDefault\b[^>]*>[\s\S]*?<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>[\s\S]*?<\/w:rPrDefault>/i)?.[1] || '',
    themeFonts: await readThemeFonts(templateZip),
    stylePrefix,
    exactTemplateStyles: stylePrefix === '',
  };
}

async function mergeTemplateStyles(userZip: JSZip, templateZip: JSZip): Promise<Set<string>> {
  const templateStyles = await templateZip.file('word/styles.xml')?.async('text');
  if (!templateStyles) return new Set();
  const styleElements = Array.from(templateStyles.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/gi)).map(match => match[0]);
  const ids = new Set(styleElements.map(style => style.match(/\bw:styleId="([^"]+)"/i)?.[1]).filter((id): id is string => Boolean(id)));
  const imported = styleElements.map(style => {
    const withOwnId = style.replace(/(\bw:styleId=")([^"]+)(")/i, `$1${STYLE_PREFIX}$2$3`);
    return remapStyleReferences(withOwnId, ids);
  }).join('');

  const userPart = userZip.file('word/styles.xml');
  if (!userPart) {
    userZip.file('word/styles.xml', templateStyles.replace(/<\/w:styles>/i, `${imported}</w:styles>`));
    return ids;
  }
  const userStyles = await userPart.async('text');
  userZip.file('word/styles.xml', userStyles.replace(/<\/w:styles>/i, `${imported}</w:styles>`));
  return ids;
}

async function installExactTemplateStyles(userZip: JSZip, templateZip: JSZip): Promise<Set<string>> {
  const templateStyles = await templateZip.file('word/styles.xml')?.async('text');
  if (!templateStyles) throw new Error('会议模板缺少 Word 样式表');
  const ids = new Set(
    Array.from(templateStyles.matchAll(/<w:style\b[^>]*\bw:styleId="([^"]+)"[^>]*>[\s\S]*?<\/w:style>/gi))
      .map(match => match[1])
      .filter(Boolean)
  );
  userZip.file('word/styles.xml', templateStyles);

  // These package parts are referenced by the official styles and numbering.
  // Keeping their original paths lets existing document relationships continue
  // to resolve while preserving the exact Word style definitions.
  for (const partPath of ['word/numbering.xml', 'word/fontTable.xml', 'word/theme/theme1.xml']) {
    const part = templateZip.file(partPath);
    if (part) userZip.file(partPath, await part.async('uint8array'));
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const relsPart = userZip.file(relsPath);
  if (relsPart && templateZip.file('word/numbering.xml')) {
    let rels = await relsPart.async('text');
    if (!/relationships\/numbering/i.test(rels)) {
      const nextId = Math.max(0, ...Array.from(rels.matchAll(/\bId="rId(\d+)"/gi)).map(match => Number(match[1]))) + 1;
      rels = rels.replace(
        /<\/Relationships>/i,
        `<Relationship Id="rId${nextId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
      );
      userZip.file(relsPath, rels);
    }
  }

  const contentTypesPart = userZip.file('[Content_Types].xml');
  if (contentTypesPart && templateZip.file('word/numbering.xml')) {
    let contentTypes = await contentTypesPart.async('text');
    if (!/PartName="\/word\/numbering\.xml"/i.test(contentTypes)) {
      contentTypes = contentTypes.replace(
        /<\/Types>/i,
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
      );
      userZip.file('[Content_Types].xml', contentTypes);
    }
  }
  return ids;
}

function sanitizedSamplePPr(sample: ParagraphSample, context: TemplateFormatContext): string {
  const direct = sample.xml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/i)?.[1] || '';
  const effective = context.defaultPPr + styleChainProperties(sample.styleId, context.styles, 'pPr') + direct;
  let inner = remapStyleReferences(effective, context.styleIds, context.stylePrefix)
    .replace(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/gi, '')
    .replace(/<w:(keepNext|keepLines|pageBreakBefore|widowControl)\b[^>]*(?:\/>|>[\s\S]*?<\/w:\1>)/gi, '');
  if (!context.exactTemplateStyles) inner = inner.replace(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/gi, '');
  if (sample.styleId && context.styleIds.has(sample.styleId)) {
    inner = inner.replace(/<w:pStyle\b[^>]*\/?\s*>/gi, '');
    inner = `<w:pStyle w:val="${context.stylePrefix}${sample.styleId}"/>${inner}`;
  }
  return inner;
}

function sampleRunProperties(sample: ParagraphSample, context: TemplateFormatContext): string {
  const direct = sample.xml.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || '';
  const effective = context.defaultRPr + styleChainProperties(sample.styleId, context.styles, 'rPr') + direct;
  return materializeThemeFonts(remapStyleReferences(effective, context.styleIds, context.stylePrefix), context.themeFonts);
}

function keepUserStructuralPPr(xml: string, keepNumbering: boolean): string {
  return [
    keepNumbering ? xml.match(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/i)?.[0] || '' : '',
    xml.match(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/i)?.[0] || '',
  ].join('');
}

function semanticRunProperties(rPr: string): string {
  const names = ['b', 'bCs', 'i', 'iCs', 'u', 'strike', 'dstrike', 'vertAlign', 'caps', 'smallCaps', 'rtl', 'noProof', 'vanish'];
  return names.map(name => rPr.match(new RegExp(`<w:${name}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${name}>)`, 'i'))?.[0] || '').join('');
}

function applyRunFormatting(paragraphXml: string, sampleRPr: string): string {
  if (!sampleRPr) return paragraphXml;
  return paragraphXml.replace(/<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/gi, (run, attributes: string, inner: string) => {
    // Drawing/object runs carry geometry, not article typography.
    if (!/<w:(?:t|instrText|delText|tab|br)\b/i.test(inner)) return run;
    const existing = inner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i);
    const semantics = existing ? semanticRunProperties(existing[1]) : '';
    const newRPr = `<w:rPr>${sampleRPr}${semantics}</w:rPr>`;
    const newInner = existing
      ? inner.replace(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/i, newRPr)
      : `${newRPr}${inner}`;
    return `<w:r${attributes}>${newInner}</w:r>`;
  });
}

function formatParagraph(xml: string, sample: ParagraphSample, context: TemplateFormatContext): string {
  const oldPPr = xml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '';
  const newPPr = `<w:pPr>${sanitizedSamplePPr(sample, context)}${keepUserStructuralPPr(oldPPr, !context.exactTemplateStyles)}</w:pPr>`;
  let result = oldPPr
    ? xml.replace(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i, newPPr)
    : xml.replace(/^(<w:p\b[^>]*>)/i, `$1${newPPr}`);
  result = applyRunFormatting(result, sampleRunProperties(sample, context));
  return result;
}

function paragraphInnerWithoutProperties(xml: string): string {
  return (xml.match(/^<w:p\b[^>]*>([\s\S]*?)<\/w:p>$/i)?.[1] || '')
    .replace(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i, '');
}

function mergeRunInHeadings(bodyXml: string): string {
  const marker = '<!--STYLEGPT_RUN_IN_HEADING-->';
  const pattern = new RegExp(`${marker}(<w:p\\b[^>]*>[\\s\\S]*?<\\/w:p>)([\\s\\r\\n]*)(<w:p\\b[^>]*>[\\s\\S]*?<\\/w:p>)`, 'gi');
  let merged = bodyXml.replace(pattern, (_whole, heading: string, gap: string, body: string) => {
    let headingInner = paragraphInnerWithoutProperties(heading);
    const headingText = paragraphText(heading);
    if (headingText && !/[.!?。！？:]$/.test(headingText)) {
      headingInner = headingInner.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)(?![\s\S]*<w:t\b)/i,
        (_match, open: string, value: string, close: string) => `${open}${value}.${close}`);
    }
    const bodyOpen = body.match(/^<w:p\b[^>]*>/i)?.[0] || '<w:p>';
    const bodyPPr = body.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || '<w:pPr/>';
    const bodyInner = paragraphInnerWithoutProperties(body);
    return `${bodyOpen}${bodyPPr}${headingInner}<w:r><w:t xml:space="preserve"> </w:t></w:r>${bodyInner}</w:p>${gap}`;
  });
  merged = merged.replace(new RegExp(marker, 'g'), '');
  return merged;
}

function setReferenceMarker(paragraph: string, marker: string): string {
  let changed = false;
  return paragraph.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/gi, (_whole, open: string, raw: string, close: string) => {
    if (changed || !decodeXml(raw).trim()) return `${open}${raw}${close}`;
    changed = true;
    const text = decodeXml(raw).replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '');
    return `${open}${encodeXml(marker + text)}${close}`;
  });
}

function normalizeReferenceParagraphOrder(body: string, order: 'numeric' | 'author-year'): string {
  const elements: Array<{ start: number; end: number; tag: 'p' | 'tbl'; xml: string }> = [];
  const opening = /<w:(p|tbl)\b/gi;
  let cursor = 0;
  while (cursor < body.length) {
    opening.lastIndex = cursor;
    const match = opening.exec(body);
    if (!match) break;
    const tag = match[1].toLowerCase() as 'p' | 'tbl';
    const close = new RegExp(`<\\/w:${tag}>`, 'gi');
    close.lastIndex = opening.lastIndex;
    const end = close.exec(body);
    if (!end) break;
    elements.push({ start: match.index, end: end.index + end[0].length, tag, xml: body.slice(match.index, end.index + end[0].length) });
    cursor = end.index + end[0].length;
  }

  const headingIndex = elements.findIndex(element => element.tag === 'p'
    && /^(?:references?|bibliography|参考文献)\s*[:：]?$/i.test(paragraphText(element.xml).replace(/^\d+(?:\.\d+)*[.)]?\s*/, '')));
  if (headingIndex < 0) return body;

  const slots: number[] = [];
  for (let index = headingIndex + 1; index < elements.length; index += 1) {
    const element = elements[index];
    if (element.tag !== 'p') break;
    const text = paragraphText(element.xml);
    if (!text) continue;
    const styleId = paragraphStyleId(element.xml);
    if (/^(?:heading|head)/i.test(styleId)) break;
    if (/^(?:appendix|acknowledg(?:e)?ments?|authors?[’']? background)\b/i.test(text)) break;
    slots.push(index);
  }
  if (slots.length === 0) return body;

  const sorted = slots.map(index => elements[index].xml).sort((left, right) => {
    if (order === 'numeric') return 0;
    const clean = (value: string) => paragraphText(value).replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '');
    return clean(left).localeCompare(clean(right), 'en', { sensitivity: 'base', numeric: true });
  }).map((paragraph, index) => {
    // Official ACM/IEEE reference styles often generate [n] through Word
    // numbering. Adding another literal marker would render as "[1] [1]".
    const marker = order === 'numeric' && !/<w:numPr\b/i.test(paragraph) ? `[${index + 1}] ` : '';
    return setReferenceMarker(paragraph, marker);
  });

  const replacements = new Map(slots.map((slot, index) => [slot, sorted[index]]));
  let output = '';
  cursor = 0;
  elements.forEach((element, index) => {
    output += body.slice(cursor, element.start);
    output += replacements.get(index) || element.xml;
    cursor = element.end;
  });
  return output + body.slice(cursor);
}

function transformTopLevelParagraphs(
  body: string,
  transform: (paragraph: string, index: number) => string,
  transformTable: (table: string) => string = table => table,
): string {
  let cursor = 0;
  let paragraphIndex = 0;
  let result = '';
  const opening = /<w:(p|tbl)\b/gi;
  while (cursor < body.length) {
    opening.lastIndex = cursor;
    const match = opening.exec(body);
    if (!match) return result + body.slice(cursor);
    result += body.slice(cursor, match.index);
    const tag = match[1].toLowerCase();
    const close = new RegExp(`<\\/w:${tag}>`, 'gi');
    close.lastIndex = opening.lastIndex;
    const end = close.exec(body);
    if (!end) return result + body.slice(match.index);
    const element = body.slice(match.index, end.index + end[0].length);
    result += tag === 'tbl' ? transformTable(element) : transform(element, paragraphIndex++);
    cursor = end.index + end[0].length;
  }
  return result;
}

function formatTableWithTemplateStyles(
  tableXml: string,
  samples: Record<Role, ParagraphSample>,
  context: TemplateFormatContext,
  minimalBorders = false,
): string {
  let rowIndex = 0;
  let formattedTable = tableXml.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi, row => {
    let formattedRow = row.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi, paragraph => {
      const role: Role = /<w:(?:drawing|pict)\b/i.test(paragraph)
        ? 'image'
        : rowIndex === 0 ? 'tableHead' : 'tableCell';
      return formatParagraph(paragraph, samples[role], context);
    });
    if (rowIndex === 0) {
      if (/<w:trPr\b/i.test(formattedRow)) {
        formattedRow = formattedRow.replace(/<w:trPr\b([^>]*)>/i, '<w:trPr$1><w:tblHeader/>');
      } else {
        formattedRow = formattedRow.replace(/^(<w:tr\b[^>]*>)/i, '$1<w:trPr><w:tblHeader/></w:trPr>');
      }
    }
    rowIndex += 1;
    return formattedRow;
  });
  if (minimalBorders) {
    const borders = '<w:tblBorders><w:top w:val="single" w:sz="12" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="12" w:space="0" w:color="000000"/><w:bottom w:val="single" w:sz="12" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="12" w:space="0" w:color="000000"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideV w:val="nil"/></w:tblBorders>';
    if (/<w:tblPr\b/i.test(formattedTable)) {
      formattedTable = formattedTable.replace(/<w:tblBorders\b[^>]*>[\s\S]*?<\/w:tblBorders>/i, '')
        .replace(/<w:tblPr\b([^>]*)>/i, '<w:tblPr$1><w:jc w:val="center"/>' + borders);
    } else {
      formattedTable = formattedTable.replace(/^(<w:tbl\b[^>]*>)/i, '$1<w:tblPr><w:jc w:val="center"/>' + borders + '</w:tblPr>');
    }
  }
  return formattedTable;
}

function geometryChildren(sectPr: string): string {
  const names = ['pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'cols', 'docGrid'];
  return names.map(name => sectPr.match(new RegExp(`<w:${name}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${name}>)`, 'i'))?.[0] || '').join('');
}

function applyTemplatePageGeometry(documentXml: string, templateXml: string): string {
  const templateSections = Array.from(templateXml.matchAll(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/gi));
  const source = templateSections.at(-1)?.[0];
  if (!source) return documentXml;
  const geometry = geometryChildren(source);
  if (!geometry) return documentXml;
  const geometryPattern = /<w:(?:pgSz|pgMar|paperSrc|pgBorders|lnNumType|cols|docGrid)\b[^>]*(?:\/>|>[\s\S]*?<\/w:(?:pgSz|pgMar|paperSrc|pgBorders|lnNumType|cols|docGrid)>)/gi;
  return documentXml.replace(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi, (_whole, attrs: string, inner: string) => {
    return `<w:sectPr${attrs}>${inner.replace(geometryPattern, '')}${geometry}</w:sectPr>`;
  });
}

function applyExplicitPageGeometry(documentXml: string, geometry: string): string {
  const geometryPattern = /<w:(?:pgSz|pgMar|paperSrc|pgBorders|lnNumType|cols|docGrid)\b[^>]*(?:\/>|>[\s\S]*?<\/w:(?:pgSz|pgMar|paperSrc|pgBorders|lnNumType|cols|docGrid)>)/gi;
  return documentXml.replace(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi, (_whole, attrs: string, inner: string) => {
    return `<w:sectPr${attrs}>${inner.replace(geometryPattern, '')}${geometry}</w:sectPr>`;
  });
}

function removeHeadersAndFooters(documentXml: string): string {
  return documentXml.replace(/<w:sectPr\b([^>]*)>([\s\S]*?)<\/w:sectPr>/gi, (_whole, attrs: string, inner: string) => {
    const cleaned = inner
      .replace(/<w:(?:headerReference|footerReference)\b[^>]*\/?\s*>/gi, '')
      .replace(/<w:titlePg\b[^>]*\/?\s*>/gi, '');
    return `<w:sectPr${attrs}>${cleaned}</w:sectPr>`;
  });
}

async function removeHeaderFooterPackageParts(zip: JSZip): Promise<void> {
  for (const path of Object.keys(zip.files)) {
    if (/^word\/(?:header|footer)\d+\.xml$/i.test(path)
      || /^word\/_rels\/(?:header|footer)\d+\.xml\.rels$/i.test(path)) {
      zip.remove(path);
    }
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const relsPart = zip.file(relsPath);
  if (relsPart) {
    const rels = (await relsPart.async('text')).replace(
      /<Relationship\b[^>]*Type="[^"]*\/(?:header|footer)"[^>]*\/>/gi,
      '',
    );
    zip.file(relsPath, rels);
  }

  const contentTypesPart = zip.file('[Content_Types].xml');
  if (contentTypesPart) {
    const contentTypes = (await contentTypesPart.async('text')).replace(
      /<Override\b[^>]*PartName="\/word\/(?:header|footer)\d+\.xml"[^>]*\/>/gi,
      '',
    );
    zip.file('[Content_Types].xml', contentTypes);
  }
}

export async function generateFromTemplatePreservingFormat(
  templateFile: File,
  userFile: File,
  recognizedContent?: TemplateContentData,
  options: TemplateMappingOptions = {},
): Promise<Blob> {
  const [templateZip, userZip] = await Promise.all([
    JSZip.loadAsync(await templateFile.arrayBuffer()),
    JSZip.loadAsync(await userFile.arrayBuffer()),
  ]);
  if (options.additionalStylesXml) {
    const stylesPart = templateZip.file('word/styles.xml');
    if (!stylesPart) throw new Error('会议模板缺少 Word 样式表');
    const stylesXml = await stylesPart.async('text');
    templateZip.file('word/styles.xml', stylesXml.replace(/<\/w:styles>/i, `${options.additionalStylesXml}</w:styles>`));
  }
  const [templateXml, userXml] = await Promise.all([
    templateZip.file('word/document.xml')?.async('text'),
    userZip.file('word/document.xml')?.async('text'),
  ]);
  if (!templateXml) throw new Error('无法读取会议模板的正文 XML');
  if (!userXml) throw new Error('无法读取用户文章的正文 XML');

  const samples = chooseSamples(parseSamples(templateXml), options.roleStyleIds);
  const styleIds = options.exactTemplateStyles
    ? await installExactTemplateStyles(userZip, templateZip)
    : await mergeTemplateStyles(userZip, templateZip);
  const formatContext = await buildFormatContext(templateZip, styleIds, options.exactTemplateStyles ? '' : STYLE_PREFIX);
  const bodyMatch = userXml.match(/(<w:body\b[^>]*>)([\s\S]*?)(<\/w:body>)/i);
  if (!bodyMatch) throw new Error('用户文章缺少有效正文区域');

  let inReferences = false;
  let inAbstract = false;
  let frontMatter = true;
  let contentIndex = 0;
  let previousRole: Role | undefined;
  const roleCounts = new Map<Role, number>();
  let transformedBody = transformTopLevelParagraphs(bodyMatch[2], paragraph => {
    const sourceStyleId = paragraphStyleId(paragraph);
    if (options.exactTemplateStyles
      && sourceStyleId
      && EXACT_NAMED_STYLE_IDS.has(sourceStyleId)
      && styleIds.has(sourceStyleId)) {
      const exactStyleSample: ParagraphSample = {
        xml: `<w:p><w:pPr><w:pStyle w:val="${sourceStyleId}"/></w:pPr></w:p>`,
        text: '',
        styleId: sourceStyleId,
        role: 'body',
      };
      roleCounts.set('body', (roleCounts.get('body') || 0) + 1);
      return formatParagraph(paragraph, exactStyleSample, formatContext);
    }
    const text = paragraphText(paragraph);
    if (!text) {
      if (/<m:oMath(?:Para)?\b/i.test(paragraph)) {
        roleCounts.set('equation', (roleCounts.get('equation') || 0) + 1);
        return formatParagraph(paragraph, samples.equation, formatContext);
      }
      if (/<w:(?:drawing|pict)\b/i.test(paragraph)) {
        roleCounts.set('image', (roleCounts.get('image') || 0) + 1);
        return formatParagraph(paragraph, samples.image, formatContext);
      }
      return paragraph;
    }
    const recognizedRole = roleFromRecognizedContent(text, recognizedContent);
    let role = recognizedRole || roleForParagraph(paragraph, text, contentIndex);
    const cleanHeadingText = text.replace(/[’‘]/g, "'").replace(/^\s*\d+(?:\.\d+)*[.)]?\s*/, '').trim();
    // This back-matter label must always terminate References. AI section
    // extraction can occasionally label it as level 3, which would otherwise
    // make the run-in-heading merger append it to the final bibliography item.
    if (/^authors?'?\s+background\s*[:：]?$/i.test(cleanHeadingText)) role = 'heading1';
    if (text.length > 180 && (role === 'heading1' || role === 'heading2' || role === 'heading3')) role = 'body';

    if (contentIndex === 0 && role === 'body') role = 'title';
    if (options.bilingualTitles
      && contentIndex === 1
      && !recognizedRole
      && (role === 'body' || role === 'authors')
      && /[A-Za-z]{3}/.test(text)
      && text.length > 15
      && !/@|\b(?:university|institute|department|faculty|college)\b/i.test(text)) {
      role = 'titleSecondary';
    }
    if (role === 'abstract' || role === 'abstractZh' || role === 'abstractEn') {
      inAbstract = true;
    } else if (role === 'keywords' || role === 'keywordsZh' || role === 'keywordsEn') {
      inAbstract = false;
    } else if (role === 'heading1' || role === 'heading2' || role === 'heading3' || role === 'references') {
      inAbstract = false;
      frontMatter = false;
    } else if (inAbstract && role === 'body') {
      role = options.bilingualTitles ? 'abstractEn' : 'abstract';
    }

    if (role === 'body' && previousRole && ['heading1', 'heading2', 'heading3'].includes(previousRole)) {
      role = 'postHeadBody';
    }

    const referenceHeading = role === 'references';
    if (referenceHeading) inReferences = true;
    else if (inReferences && (role === 'heading1' || role === 'heading2' || role === 'heading3')) inReferences = false;
    else if (inReferences && role === 'body') role = 'references';
    contentIndex += 1;
    roleCounts.set(role, (roleCounts.get(role) || 0) + 1);
    // The References/Bibliography label follows the template section-heading
    // format; only the entries below it use the template reference/body sample.
    let result = formatParagraph(paragraph, samples[referenceHeading ? 'referenceHeading' : role], formatContext);
    if (options.uppercaseRoles?.includes(role)) result = transformParagraphText(result, value => value.toUpperCase());
    previousRole = role;
    return options.runInHeading3 && role === 'heading3'
      ? `<!--STYLEGPT_RUN_IN_HEADING-->${result}`
      : result;
  }, options.exactTemplateStyles
    ? table => formatTableWithTemplateStyles(table, samples, formatContext, options.minimalTableBorders)
    : undefined);
  if (options.runInHeading3) transformedBody = mergeRunInHeadings(transformedBody);
  if (options.referenceOrder) transformedBody = normalizeReferenceParagraphOrder(transformedBody, options.referenceOrder);

  console.log('🧭 文章语义映射:', JSON.stringify(Object.fromEntries(roleCounts)));
  console.log('🧩 原始对象保留:', JSON.stringify({
    tables: (userXml.match(/<w:tbl\b/gi) || []).length,
    drawings: (userXml.match(/<w:drawing\b/gi) || []).length,
    pictures: (userXml.match(/<w:pict\b/gi) || []).length,
    hyperlinks: (userXml.match(/<w:hyperlink\b/gi) || []).length,
    fields: (userXml.match(/<w:fldChar\b/gi) || []).length,
  }));

  let outputXml = userXml.replace(bodyMatch[0], `${bodyMatch[1]}${transformedBody}${bodyMatch[3]}`);
  outputXml = options.pageGeometry
    ? applyExplicitPageGeometry(outputXml, options.pageGeometry)
    : applyTemplatePageGeometry(outputXml, templateXml);
  if (options.removeHeadersAndFooters) {
    outputXml = removeHeadersAndFooters(outputXml);
    await removeHeaderFooterPackageParts(userZip);
  }
  userZip.file('word/document.xml', outputXml);

  await makeDocxDirectlyEditable(userZip);

  return userZip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
