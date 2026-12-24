import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';

const OPEN_TAG = '<openui-lang>';
const CLOSE_TAG = '</openui-lang>';
const OPEN_LINE = /^ {0,3}<openui-lang>/;
const FENCE_MARKER = /^(`{3,}|~{3,})/;
const LANGUAGE_LINE = /^\s*openui-lang\s*$/;
const RECOVERED_BODY_LABEL = 'oc-recovered-body-label';
const UI_PROGRAM = /root[ \t]*=[ \t]*Stack[ \t]*\(/;
const UI_PROGRAM_LINE = new RegExp(`^\\s*${UI_PROGRAM.source}`);
const BARE_OPENER = /^ {0,3}(?:`{3,}|~{3,})[ \t\r]*$/m;

type ProgramCheck = (source: string) => boolean;
let programCheck: ProgramCheck | null = null;

export const loadProgramCheck = (): Promise<ProgramCheck> => programCheck
  ? Promise.resolve(programCheck)
  : import('./catalog').then(({ NO_EXTENSION_BLOCKS, parseUiBlock }) => {
    programCheck = (source) => parseUiBlock(source, true, false, NO_EXTENSION_BLOCKS, false).kind === 'ready';
    return programCheck;
  });

export const needsProgramCheck = (text: string): boolean => !programCheck && BARE_OPENER.test(text) && UI_PROGRAM.test(text);

export const mayHoldUiBlock = (text: string): boolean => text.includes('openui') || UI_PROGRAM.test(text);

export function replyBlockFences(text: string, valid: ProgramCheck): string {
  const markdown = fenceReplyUiBlocks(text);
  const blocks: string[] = [];
  for (const node of fromMarkdown(markdown).children) {
    if (node.type !== 'code' || node.lang !== 'openui-lang' || (node.meta && node.meta !== RECOVERED_BODY_LABEL) || !node.position) continue;
    const source = markdown.slice(node.position.start.offset, node.position.end.offset);
    const marker = FENCE_MARKER.exec(source)?.[1];
    const last = /^ {0,3}(`+|~+)[ \t]*$/.exec(source.slice(source.lastIndexOf('\n') + 1))?.[1];
    if (!marker || !last || last.length < marker.length || last[0] !== marker[0]) continue;
    if (valid(replyUiBlockProgram(node.value, node.meta))) {
      blocks.push(node.meta === RECOVERED_BODY_LABEL ? marker + source.slice(source.indexOf('\n')) : source);
    }
  }
  return blocks.join('\n\n');
}

function startsUiProgram(lines: string[], allowHashComments = false): boolean {
  for (const line of lines) {
    const statement = line.trim();
    if (!statement || statement.startsWith('//') || (allowHashComments && statement.startsWith('#'))) continue;
    return UI_PROGRAM_LINE.test(line);
  }
  return false;
}

function lineOf(starts: number[], offset: number): number {
  let line = 0;
  let end = starts.length;
  while (line + 1 < end) {
    const mid = Math.floor((line + end) / 2);
    if (starts[mid] <= offset) line = mid;
    else end = mid;
  }
  return line;
}

function bodyLabelIndex(lines: string[]): number {
  const firstContent = lines.findIndex((line) => line.trim() !== '');
  return firstContent >= 0 && LANGUAGE_LINE.test(lines[firstContent]) ? firstContent : -1;
}

export function replyUiBlockProgram(code: string, meta: string | null | undefined): string {
  if (meta !== RECOVERED_BODY_LABEL) return code;
  const lines = code.split('\n');
  const index = bodyLabelIndex(lines);
  if (index < 0) return code;
  lines.splice(index, 1);
  return lines.join('\n');
}

function fenceOpeners(text: string, lines: string[], preserveReplySource: boolean) {
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const insideCode = new Set<number>();
  const openers = new Map<number, string>();
  const languageLines = new Set<number>();
  const visit = (node: Nodes, topLevel: boolean) => {
    if (node.type === 'code') {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start === undefined || end === undefined) return;
      const first = lineOf(starts, start);
      const last = lineOf(starts, end);
      for (let line = first; line <= last; line += 1) insideCode.add(line);
      const column = start - starts[first];
      const marker = FENCE_MARKER.exec(lines[first].slice(column))?.[1];
      if (!marker) return;
      const opener = `${lines[first].slice(0, column)}${marker}openui-lang`;
      if (node.lang === 'openui' && !node.meta) {
        openers.set(first, opener);
        return;
      }
      if (node.lang === 'openui-lang' && node.meta === RECOVERED_BODY_LABEL) {
        openers.set(first, opener);
        return;
      }
      if (node.lang || node.meta || !topLevel) return;

      const body = node.value.includes('openui-lang') ? node.value.split('\n') : [];
      const label = bodyLabelIndex(body);
      if (label >= 0 && startsUiProgram(body.slice(label + 1), true)) {
        openers.set(first, preserveReplySource ? `${opener} ${RECOVERED_BODY_LABEL}` : opener);
        if (!preserveReplySource) languageLines.add(first + 1 + label);
      } else if (recoversBareProgram(node.value, marker, last > first ? lines[last] : null)) {
        openers.set(first, opener);
      }
      return;
    }
    if ('children' in node) for (const child of node.children) visit(child, node.type === 'root');
  };
  visit(fromMarkdown(text), false);
  return { insideCode, openers, languageLines };
}

function recoversBareProgram(source: string, marker: string, lastLine: string | null): boolean {
  const close = lastLine?.trim().replace(/\r$/, '');
  const closed = !!close && close[0] === marker[0] && close.length >= marker.length && /^(`+|~+)$/.test(close);
  return closed ? !!programCheck?.(source) : startsUiProgram(source.split('\n'));
}

export const fenceReplyUiBlocks = (text: string): string => fenceUiBlocks(text, true);

export function fenceUiBlocks(text: string, preserveReplySource = false): string {
  if (!text.includes('openui') && !UI_PROGRAM.test(text)) return text;
  if (!text.includes(OPEN_TAG) && !/[`~][ \t]*openui(?:\s|$)/.test(text)) {
    const bare = BARE_OPENER.exec(text);
    if (!bare || !text.includes('Stack', bare.index)) return text;
  }
  const lines = text.split('\n');
  const { insideCode, openers, languageLines } = fenceOpeners(text, lines, preserveReplySource);
  const out: string[] = [];
  let inTag = false;

  const takeBody = (line: string) => {
    const close = line.indexOf(CLOSE_TAG);
    if (close < 0) {
      out.push(line);
      return;
    }
    const body = line.slice(0, close);
    const after = line.slice(close + CLOSE_TAG.length).trim();
    if (body.trim()) out.push(body);
    out.push('```');
    if (after) out.push(after);
    inTag = false;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (inTag) {
      takeBody(line);
      continue;
    }
    if (languageLines.has(index)) continue;
    const opener = openers.get(index);
    if (opener) {
      out.push(opener);
      continue;
    }
    if (insideCode.has(index) || !OPEN_LINE.test(line)) {
      out.push(line);
      continue;
    }
    out.push('```openui-lang');
    inTag = true;
    const rest = line.slice(line.indexOf(OPEN_TAG) + OPEN_TAG.length);
    if (rest.trim()) takeBody(rest);
  }
  return out.join('\n');
}
