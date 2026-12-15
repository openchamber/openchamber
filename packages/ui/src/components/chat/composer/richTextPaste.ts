import { isMailtoUrl } from '@/lib/url';
import { hasCopyMarker } from '../markdown/copyMarker';

const MAX_RAW_HTML_LENGTH = 10_000_000;
const MAX_HTML_LENGTH = 2_000_000;
const MAX_ELEMENTS = 50_000;
const MAX_OUTPUT_LENGTH = 2_000_000;
const MAX_WORK_LENGTH = 20_000_000;
const MAX_LIST_DEPTH = 8;
const DATA_URL_ATTRIBUTE = /=\s*(["'])\s*data:[^"']*\1/gi;

type ClipboardLike = Pick<DataTransfer, 'getData' | 'types'>;

export type RichPasteOptions = {
  isReferenceLink: (url: string) => boolean;
};

export function richTextFromClipboard(data: ClipboardLike, options: RichPasteOptions): string | null {
  try {
    const types = Array.from(data.types ?? []);
    if (types.includes('vscode-editor-data')) return null;
    const html = types.includes('text/html') ? data.getData('text/html') : '';
    let doc: Document | null = null;
    try {
      doc = html ? parseHtml(html) : null;
      if (doc && hasCopyMarker(doc)) return null;
    } catch {
      doc = null;
    }
    const plain = data.getData('text/plain');
    const markdown = types.includes('text/markdown') ? data.getData('text/markdown') : '';
    const result = markdown.trim()
      ? unwrapReferenceLinks(markdown.replace(/\r\n?/g, '\n'), options.isReferenceLink)
      : convertDocument(doc, options.isReferenceLink, plain);
    return result !== null && (result.startsWith('!') || plain.startsWith('!')) ? null : result;
  } catch {
    return null;
  }
}

const MARKDOWN_LINK = /(?<!!)\[((?:[^[\]\\]|\\.)*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g;

function unwrapReferenceLinks(markdown: string, isReferenceLink: (url: string) => boolean): string {
  if (markdown.length > MAX_HTML_LENGTH || markdown.includes('`') || markdown.includes('~~~')) return markdown;
  return markdown.replace(MARKDOWN_LINK, (whole: string, _label: string, url: string) => (isReferenceLink(url) ? url : whole));
}

type Marks = { bold: boolean; italic: boolean };
type Run = { text: string; bold: boolean; italic: boolean; code: boolean; href?: string; br?: boolean };
type Block = { text: string; group?: string };
type WordList = { key: string; counters: { key: string; number: number }[]; columns: number[]; delimiter: string };
type ListFlow = { delimiter: string | null; next: number | null };
type Context = {
  isReferenceLink: (url: string) => boolean;
  formatted: boolean;
  visible: string[];
  listItems: Set<number>;
  size: number;
  listDepth: number;
};

const SKIPPED_TAGS = new Set(['HEAD', 'STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT', 'O:P', 'IMG', 'BUTTON', 'SVG', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'PICTURE', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'OBJECT']);
const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'CENTER', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION',
  'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HGROUP', 'HR', 'LI', 'MAIN', 'NAV', 'P', 'SECTION', 'SUMMARY',
]);
const CONTAINER_SELECTOR = [...BLOCK_TAGS, 'UL', 'OL', 'TABLE', 'PRE'].join(',').toLowerCase();
const CODE_TAGS = new Set(['CODE', 'KBD', 'SAMP', 'TT']);
const MARKER_EDGES = /^[\s\u00a0]+|[\s\u00a0]+$/g;
const ORDERED_MARKER = /^(?:\d+|[a-zA-Z]{1,4})[.)]$/;
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all/i;
const MSO_LIST_ITEM = /mso-list\s*:\s*(l\d+)\s+level(\d+)(?:\s+(lfo\d+))?/i;
const MSO_LIST_IGNORE = /mso-list\s*:\s*ignore/i;
const PRESERVED_WHITE_SPACE = /white-space\s*:\s*pre(?:-wrap)?\b/i;
const MONOSPACE_FONT = /font-family\s*:[^;]*(?<![\w-])monospace(?![\w-])/i;
const LIST_MARKER = /^\s*(?:((?:\d+|[ivxlcdm]+|\p{L})[.)]|o(?=\t|\s{2}))(?=\s|$)|[•·▪◦§*\-–](?=\s))/iu;
const BREAK: Run = { text: '\n', bold: false, italic: false, code: false, br: true };

function parseHtml(html: string): Document | null {
  if (html.length > MAX_RAW_HTML_LENGTH) return null;
  let dataUrlLength = 0;
  for (const match of html.matchAll(DATA_URL_ATTRIBUTE)) dataUrlLength += match[0].length;
  if (html.length - dataUrlLength > MAX_HTML_LENGTH) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body && doc.body.getElementsByTagName('*').length <= MAX_ELEMENTS ? doc : null;
}

const WORDS = /[\p{L}\p{N}]+/gu;

function sameWords(context: Context, plain: string): boolean {
  if (plain.length > MAX_OUTPUT_LENGTH) return false;
  const actual = plain.split(/\r?\n/).flatMap((text, line) => {
    const hasMarkerWord = Boolean(LIST_MARKER.exec(text)?.[1]);
    return (text.toLowerCase().match(WORDS) ?? []).map((word, index) => ({ word, line, marker: hasMarkerWord && index === 0 }));
  });
  let position = 0;
  let listStart = false;
  for (const [index, entry] of context.visible.entries()) {
    listStart = listStart || context.listItems.has(index);
    for (const word of entry.toLowerCase().match(WORDS) ?? []) {
      while (listStart && actual[position]?.marker
        && (actual[position].word !== word || (actual[position + 1]?.line === actual[position].line && actual[position + 1].word === word))) position += 1;
      listStart = false;
      if (actual[position]?.word !== word) return false;
      position += 1;
    }
  }
  return actual.length === position || ((listStart || context.listItems.has(context.visible.length)) && actual.slice(position).every((token) => token.marker));
}

function convertDocument(doc: Document | null, isReferenceLink: (url: string) => boolean, plain: string): string | null {
  if (!doc || isSpreadsheet(doc, doc.body) || !hasTextOutsideCode(doc.body)) return null;
  const context: Context = { isReferenceLink, formatted: false, visible: [], listItems: new Set(), size: 0, listDepth: 0 };
  const text = joinBlocks(convertContainer(doc.body, { bold: false, italic: false }, context)).trim();
  if (!text || !context.formatted || text.length > MAX_OUTPUT_LENGTH) return null;
  return plain.trim() && !sameWords(context, plain) ? null : text;
}

function guard(context: Context, text: string): string {
  context.size += text.length;
  if (context.size > MAX_WORK_LENGTH) throw new Error('rich paste work budget');
  return text;
}

const isElement = (node: Node): node is HTMLElement => node.nodeType === 1;
const tagOf = (element: Element) => element.tagName.toUpperCase();
const styleText = (element: Element) => element.getAttribute('style') ?? '';
const isSkipped = (element: Element) => SKIPPED_TAGS.has(tagOf(element))
  || element.hasAttribute('hidden')
  || element.getAttribute('aria-hidden') === 'true'
  || HIDDEN_STYLE.test(styleText(element))
  || MSO_LIST_IGNORE.test(styleText(element));

function isSpreadsheet(doc: Document, body: HTMLElement): boolean {
  const metaMarker = Array.from(doc.getElementsByTagName('meta')).some((meta) => {
    const name = (meta.getAttribute('name') ?? '').toLowerCase();
    const content = meta.getAttribute('content') ?? '';
    return (name === 'progid' && /excel\.sheet/i.test(content))
      || (name === 'generator' && /microsoft excel/i.test(content));
  });
  const tableMarker = Array.from(doc.getElementsByTagName('table')).some((table) => (
    Array.from(table.attributes).some((attribute) => attribute.name.startsWith('data-sheets-'))
  ));
  const sheetsOrigin = doc.getElementsByTagName('google-sheets-html-origin').length > 0;
  if (!metaMarker && !tableMarker && !sheetsOrigin) return false;
  return !hasText(body, (element) => tagOf(element) === 'TABLE');
}

function hasText(root: Node, ignored: (element: HTMLElement) => boolean): boolean {
  return Array.from(root.childNodes).some((child) => {
    if (child.nodeType === 3) return Boolean((child.textContent ?? '').trim());
    return isElement(child) && !isSkipped(child) && !ignored(child) && hasText(child, ignored);
  });
}

const isCodeElement = (element: Element) => tagOf(element) === 'PRE'
  || tagOf(element) === 'CODE'
  || (PRESERVED_WHITE_SPACE.test(styleText(element)) && MONOSPACE_FONT.test(styleText(element)));

const hasTextOutsideCode = (body: HTMLElement) => hasText(body, isCodeElement);

function isBold(element: Element, inherited: boolean): boolean {
  const weight = (isElement(element) ? element.style?.fontWeight : '') ?? '';
  if (weight === 'bold' || weight === 'bolder') return true;
  if (weight === 'normal' || weight === 'lighter') return false;
  if (/^\d+$/.test(weight)) return Number(weight) >= 600;
  return tagOf(element) === 'B' || tagOf(element) === 'STRONG' || inherited;
}

function isItalic(element: Element, inherited: boolean): boolean {
  const style = (isElement(element) ? element.style?.fontStyle : '') ?? '';
  if (style === 'italic' || style === 'oblique') return true;
  if (style === 'normal') return false;
  return tagOf(element) === 'I' || tagOf(element) === 'EM' || inherited;
}

const marksFor = (element: Element, marks: Marks): Marks => ({
  bold: isBold(element, marks.bold),
  italic: isItalic(element, marks.italic),
});

const rawText = (node: Node): string => Array.from(node.childNodes).map((child) => {
  if (child.nodeType === 3) return child.textContent ?? '';
  return isElement(child) && !isSkipped(child) ? (tagOf(child) === 'BR' ? '\n' : rawText(child)) : '';
}).join('');

const longestBackticks = (text: string) => Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

function fenceBlock(code: string): string {
  const marker = '`'.repeat(Math.max(3, longestBackticks(code) + 1));
  return `${marker}\n${code.replace(/\n$/, '')}\n${marker}`;
}

function isTight(previous: Block | undefined, block: Block): boolean {
  const first = previous?.group;
  const second = block.group;
  if (!first || !second) return false;
  return first === second || (first === 'list' && second.startsWith('list:')) || (second === 'list' && first.startsWith('list:'));
}

function joinBlocks(blocks: Block[], tight = false): string {
  return blocks.map((block, index) => {
    const separator = tight || isTight(blocks[index - 1], block) ? '\n' : '\n\n';
    return (index === 0 ? '' : separator) + block.text;
  }).join('');
}

function convertContainer(container: Node, marks: Marks, context: Context): Block[] {
  const blocks: Block[] = [];
  let runs: Run[] = [];
  let wordList: WordList | null = null;
  let listColumns: number[] = [];
  const flow: ListFlow = { delimiter: null, next: null };
  const push = (...items: Block[]) => {
    if (!items.length) return;
    listColumns = [];
    flow.delimiter = null;
    flow.next = null;
    blocks.push(...items);
  };
  const flush = () => {
    const text = renderRuns(finishRuns(runs), context);
    runs = [];
    if (text) push({ text });
  };
  for (const child of Array.from(container.childNodes)) {
    if (!isElement(child)) { runs.push(...collectNode(child, marks, false)); continue; }
    if (isSkipped(child)) continue;
    const tag = tagOf(child);
    const nested = marksFor(child, marks);
    const wordItem = MSO_LIST_ITEM.exec(styleText(child));
    if (tag === 'BR') {
      runs.push(BREAK);
    } else if (tag === 'PRE' || (BLOCK_TAGS.has(tag) && isCodeElement(child))) {
      flush();
      const code = rawText(child);
      if (code.trim()) {
        context.formatted = true;
        context.visible.push(code);
        push({ text: guard(context, fenceBlock(code)) });
      }
    } else if (tag === 'UL' || tag === 'OL') {
      flush();
      blocks.push(...convertList(child, marks, context, listColumns, flow));
    } else if (tag === 'TABLE') {
      flush();
      push(...convertTable(child, marks, context));
    } else if (/^H[1-6]$/.test(tag)) {
      flush();
      const marker = wordItem ? findIgnoredMarker(child).replace(MARKER_EDGES, '') : '';
      const label = /[\p{L}\p{N}]/u.test(marker) ? marker : '';
      if (wordItem) context.listItems.add(context.visible.length);
      const heading = renderRuns(finishRuns(collectChildren(child, nested, true)), context, label ? `${label} ` : '').replace(/\s*\n\s*/g, ' ');
      if (heading) {
        context.formatted = true;
        push({ text: `${'#'.repeat(Number(tag[1]))} ${label ? `${label} ` : ''}${heading}` });
      }
    } else if (wordItem) {
      flush();
      const converted = convertWordListItem(child, nested, context, wordList, wordItem, flow);
      if (converted) {
        blocks.push(converted.block);
        wordList = converted.list;
      }
    } else if (BLOCK_TAGS.has(tag) || (!CODE_TAGS.has(tag) && tag !== 'A' && child.querySelector(CONTAINER_SELECTOR))) {
      flush();
      push(...convertContainer(child, nested, context));
    } else {
      runs.push(...collectNode(child, marks, false));
    }
  }
  flush();
  return blocks;
}

function collectChildren(node: Node, marks: Marks, inHeading: boolean, href?: string): Run[] {
  return Array.from(node.childNodes).flatMap((child) => collectNode(child, marks, inHeading, href));
}

function collectNode(node: Node, marks: Marks, inHeading: boolean, href?: string): Run[] {
  if (node.nodeType === 3) return textRun(node.textContent ?? '', { ...marks, bold: marks.bold && !inHeading }, false, href);
  if (!isElement(node) || isSkipped(node)) return [];
  const tag = tagOf(node);
  if (tag === 'BR') return [BREAK];
  if (CODE_TAGS.has(tag) || (isCodeElement(node) && tag !== 'PRE')) return textRun(rawText(node), marks, true, href);
  const nested = marksFor(node, marks);
  if (tag === 'A') return collectChildren(node, nested, inHeading, (node.getAttribute('href') ?? '').trim() || href);
  if (BLOCK_TAGS.has(tag) || tag === 'UL' || tag === 'OL' || tag === 'TABLE' || tag === 'PRE') {
    return [BREAK, ...collectChildren(node, nested, inHeading, href), BREAK];
  }
  return collectChildren(node, nested, inHeading, href);
}

function textRun(text: string, marks: Marks, code: boolean, href?: string): Run[] {
  const value = code ? text : text.replace(/[\s\u00a0]+/g, ' ');
  return value ? [{ text: value, bold: !code && marks.bold, italic: !code && marks.italic, code, href }] : [];
}

function finishRuns(source: Run[]): Run[] {
  const runs: Run[] = [];
  let lineStart = true;
  for (const run of source) {
    if (run.br) {
      if (!runs.length) continue;
      const previous = runs[runs.length - 1];
      if (!previous.code && !previous.br) previous.text = previous.text.replace(/ $/, '');
      runs.push(run);
      lineStart = true;
      continue;
    }
    const last = runs[runs.length - 1];
    const text = !run.code && (lineStart || (!last.code && last.text.endsWith(' '))) ? run.text.replace(/^ /, '') : run.text;
    if (!text) continue;
    lineStart = false;
    if (last && !last.br && last.bold === run.bold && last.italic === run.italic && last.code === run.code && last.href === run.href) {
      last.text += text;
    } else {
      runs.push({ ...run, text });
    }
  }
  const final = runs[runs.length - 1];
  if (final && !final.code && !final.br) final.text = final.text.replace(/ $/, '');
  while (runs.length && (runs[runs.length - 1].br || !runs[runs.length - 1].text)) runs.pop();
  return runs;
}

const hasWhitespaceOrControl = (value: string) => /\s/.test(value) || Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

function isWebUrl(href: string): boolean {
  if (hasWhitespaceOrControl(href)) return false;
  try {
    const url = new URL(href);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

const edgesOf = (text: string): [string, string, string, string] => {
  const [whole = '', lead = '', core = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  return [whole, lead, core, trail];
};

type Piece = { text: string; bold: boolean; italic: boolean; code: boolean; space: boolean; br?: boolean };

function piecesOf(runs: Run[], inLink: boolean): Piece[] {
  const pieces: Piece[] = [];
  for (const run of runs) {
    if (run.br) {
      pieces.push({ text: '\n', bold: false, italic: false, code: false, space: true, br: true });
    } else if (run.code) {
      pieces.push({ text: run.text, bold: false, italic: false, code: true, space: !run.text.trim() });
    } else {
      const [, lead, core, trail] = edgesOf(run.text);
      if (!core) {
        pieces.push({ text: run.text, bold: false, italic: false, code: false, space: true });
        continue;
      }
      if (lead) pieces.push({ text: lead, bold: false, italic: false, code: false, space: true });
      pieces.push({ text: inLink ? core.replace(/[\\`*_~[\]]/g, '\\$&') : core, bold: run.bold, italic: run.italic, code: false, space: false });
      if (trail) pieces.push({ text: trail, bold: false, italic: false, code: false, space: true });
    }
  }
  const before: (Piece | undefined)[] = [];
  let lastWord: Piece | undefined;
  pieces.forEach((piece, index) => {
    before[index] = lastWord;
    if (!piece.space) lastWord = piece;
  });
  const blank: boolean[] = [];
  for (let start = 0; start < pieces.length;) {
    let end = start;
    while (end < pieces.length && pieces[end].space === pieces[start].space) end += 1;
    const isBlank = pieces[start].space && pieces.slice(start, end).filter((piece) => piece.br).length > 1;
    for (let index = start; index < end; index += 1) blank[index] = isBlank;
    start = end;
  }
  let nextWord: Piece | undefined;
  for (let index = pieces.length - 1; index >= 0; index -= 1) {
    const piece = pieces[index];
    if (piece.space) {
      const blankLine = blank[index];
      piece.bold = !blankLine && Boolean(before[index]?.bold && nextWord?.bold);
      piece.italic = !blankLine && Boolean(before[index]?.italic && nextWord?.italic);
    } else {
      nextWord = piece;
    }
  }
  return pieces;
}

function codeSpan(content: string): string {
  if (!content.trim()) return content;
  const marker = '`'.repeat(longestBackticks(content) + 1);
  const pad = /^[ `]|[ `]$/.test(content) ? ' ' : '';
  return `${marker}${pad}${content}${pad}${marker}`;
}

function renderPieces(runs: Run[], context: Context, inLink: boolean): string {
  const open: string[] = [];
  let text = '';
  for (const piece of piecesOf(runs, inLink)) {
    const wanted = new Set<string>();
    if (piece.bold) wanted.add('**');
    if (piece.italic) wanted.add('*');
    const reopen: string[] = [];
    while (open.some((mark) => !wanted.has(mark))) {
      const mark = open.pop() ?? '';
      text += mark;
      if (wanted.has(mark)) reopen.push(mark);
    }
    for (const mark of ['**', '*']) {
      if (!piece.space && wanted.has(mark) && !open.includes(mark)) {
        text += mark;
        open.push(mark);
        context.formatted = true;
      }
    }
    if (piece.code) context.formatted = context.formatted || Boolean(piece.text.trim());
    text += piece.code ? codeSpan(piece.text) : piece.text;
  }
  return text + open.reverse().join('');
}

function renderRuns(runs: Run[], context: Context, visiblePrefix = ''): string {
  context.visible.push(visiblePrefix + runs.map((run) => run.text).join(''));
  let text = '';
  for (let start = 0; start < runs.length;) {
    const href = runs[start].href;
    let end = start;
    while (end < runs.length && runs[end].href === href) end += 1;
    const group = runs.slice(start, end);
    start = end;
    const [, lead, core, trail] = edgesOf(group.map((run) => run.text).join(''));
    if (href === undefined || !core) { text += renderPieces(group, context, false); continue; }
    if (context.isReferenceLink(href)) {
      context.formatted = true;
      text += `${lead}${href}${trail}`;
      continue;
    }
    const safe = /^https?:/i.test(href) ? isWebUrl(href) : isMailtoUrl(href);
    if (!safe) { text += renderPieces(group, context, false); continue; }
    if (core === href) { text += `${lead}${href}${trail}`; continue; }
    const [, innerLead, inner, innerTrail] = edgesOf(renderPieces(group, context, true));
    context.formatted = true;
    text += `${innerLead}[${inner}](${href.replace(/[\\<>]/g, (char) => encodeURIComponent(char)).replace(/\(/g, '%28').replace(/\)/g, '%29')})${innerTrail}`;
  }
  return guard(context, text.trim());
}

function listItem(content: Block[], leading: string, prefix: string, context: Context): string {
  const [first, ...rest] = joinBlocks(content, true).split('\n');
  const indent = leading + ' '.repeat(prefix.length);
  return guard(context, [leading + prefix + first, ...rest.map((line) => (line ? indent + line : line))].join('\n'));
}

const otherDelimiter = (delimiter: string | null) => (delimiter === '.' ? ')' : '.');

function convertList(list: Element, marks: Marks, context: Context, columns: number[], flow: ListFlow): Block[] {
  if (context.listDepth >= MAX_LIST_DEPTH) {
    return Array.from(list.children).flatMap((item) => (isSkipped(item) ? [] : convertContainer(item, marksFor(item, marks), context)));
  }
  context.listDepth += 1;
  try {
    const ordered = tagOf(list) === 'OL';
    const start = Number.parseInt(list.getAttribute('start') ?? '', 10);
    const flat = !list.parentElement?.closest('li, ul, ol');
    const firstLevel = Number.parseInt(Array.from(list.children).find((item) => tagOf(item) === 'LI')?.getAttribute('aria-level') ?? '', 10);
    const child = flat && firstLevel > 1;
    const continued = start === flow.next;
    const delimiter = flow.delimiter === null || child || continued ? (flow.delimiter ?? '.') : otherDelimiter(flow.delimiter);
    const numbers: number[] = [];
    const lines: { text: string; empty: boolean; ordinal?: number }[] = [];
    let childIndent = '  ';
    for (const item of Array.from(list.children)) {
      if (isSkipped(item)) continue;
      if (tagOf(item) === 'UL' || tagOf(item) === 'OL') {
        for (const nested of convertList(item, marks, context, [], { delimiter: null, next: null })) {
          lines.push({ text: nested.text.split('\n').map((line) => `${childIndent}${line}`).join('\n'), empty: false });
        }
        continue;
      }
      context.listItems.add(context.visible.length);
      const content = convertContainer(item, marksFor(item, marks), context);
      const ariaLevel = Math.min(Number.parseInt(item.getAttribute('aria-level') ?? '', 10), MAX_LIST_DEPTH);
      const level = flat && ariaLevel >= 1 ? ariaLevel : 1;
      const previous = numbers[level - 1];
      const number = previous === undefined ? (level === 1 && Number.isFinite(start) ? start : 1) : previous + 1;
      numbers.length = level;
      numbers[level - 1] = number;
      const prefix = ordered ? `${number}${delimiter} ` : '- ';
      let leading = '';
      if (flat && ariaLevel >= 1) {
        const parentColumn = columns.slice(0, level - 1).reduce((found, column) => column ?? found, 0);
        leading = ' '.repeat(parentColumn);
        columns.length = level - 1;
        columns[level - 1] = parentColumn + prefix.length;
      }
      childIndent = leading + ' '.repeat(prefix.length);
      const ordinal = level === 1 ? number : undefined;
      lines.push(content.length
        ? { text: listItem(content, leading, prefix, context), empty: false, ordinal }
        : { text: leading + prefix.trimEnd(), empty: true, ordinal });
    }
    const emitted = lines.length;
    while (lines.length && lines[lines.length - 1].empty) lines.pop();
    if (emitted > lines.length) context.listItems.add(context.visible.length);
    if (!lines.length) return [];
    if (!child) {
      const last = lines.map((line) => line.ordinal).filter((ordinal) => ordinal !== undefined).pop();
      flow.delimiter = ordered ? delimiter : null;
      flow.next = ordered && last !== undefined ? last + 1 : null;
    }
    context.formatted = true;
    return [{ text: lines.map((line) => line.text).join('\n'), group: 'list' }];
  } finally {
    context.listDepth -= 1;
  }
}

function convertWordListItem(
  paragraph: HTMLElement,
  marks: Marks,
  context: Context,
  current: WordList | null,
  item: RegExpExecArray,
  flow: ListFlow,
): { block: Block; list: WordList } | null {
  context.listItems.add(context.visible.length);
  const text = renderRuns(finishRuns(collectChildren(paragraph, marks, false)), context);
  if (!text) return null;
  const marker = findIgnoredMarker(paragraph).replace(MARKER_EDGES, '');
  const key = `${item[1]}:${item[3] ?? ''}`;
  const level = Math.min(Math.max(Number(item[2]), 1), MAX_LIST_DEPTH);
  const ordered = ORDERED_MARKER.test(marker);
  const labelled = /^\d+/.exec(marker);
  const sameList = current !== null && (level > 1 || current.key === key);
  const earlier = sameList ? current.counters.slice(0, level)[level - 1] : undefined;
  const previous = earlier?.key === key ? earlier : undefined;
  const restarted = ordered && level === 1 && previous !== undefined && labelled !== null && Number(labelled[0]) <= previous.number;
  const fresh = !sameList || restarted;
  const delimiter = fresh ? otherDelimiter(flow.delimiter) : current.delimiter;
  const counters = fresh ? [] : current.counters.slice(0, level);
  const columns = fresh ? [] : current.columns.slice(0, level - 1);
  const number = labelled ? Number(labelled[0]) : (fresh || previous === undefined ? 1 : previous.number + 1);
  counters[level - 1] = { key, number };
  const parentColumn = columns.reduce((found, column) => column ?? found, 0);
  const prefix = ordered ? `${number}${delimiter} ` : '- ';
  columns[level - 1] = parentColumn + prefix.length;
  if (ordered) flow.delimiter = delimiter;
  flow.next = null;
  context.formatted = true;
  const listKey = fresh || !current ? key : current.key;
  return {
    block: { text: listItem([{ text }], ' '.repeat(parentColumn), prefix, context), group: `list:${listKey}` },
    list: { key: listKey, counters, columns, delimiter },
  };
}

function findIgnoredMarker(element: Element): string {
  for (const child of Array.from(element.children)) {
    if (MSO_LIST_IGNORE.test(styleText(child))) return child.textContent ?? '';
    const nested = findIgnoredMarker(child);
    if (nested) return nested;
  }
  return '';
}

function convertTable(table: Element, marks: Marks, context: Context): Block[] {
  const blocks: Block[] = [];
  const visit = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const tag = tagOf(child);
      if (isSkipped(child)) continue;
      if (tag === 'TR') blocks.push(...convertRow(child, marks, context));
      else if (tag === 'THEAD' || tag === 'TBODY' || tag === 'TFOOT') visit(child);
      else if (tag === 'CAPTION') blocks.push(...convertContainer(child, marksFor(child, marks), context));
    }
  };
  visit(table);
  return blocks;
}

function convertRow(row: Element, marks: Marks, context: Context): Block[] {
  const cells = Array.from(row.children)
    .filter((cell) => !isSkipped(cell) && (tagOf(cell) === 'TD' || tagOf(cell) === 'TH'))
    .map((cell) => convertContainer(cell, marksFor(cell, marks), context));
  if (cells.every((blocks) => blocks.length <= 1 && !blocks[0]?.text.includes('\n'))) {
    const line = cells.map((blocks) => blocks[0]?.text ?? '').join('\t');
    return line.trim() ? [{ text: line, group: 'row' }] : [];
  }
  return cells.flat();
}
