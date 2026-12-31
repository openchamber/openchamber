import { parseMarkdownIntoBlocks } from 'streamdown';

const CONTAINED_BLOCK = /^(?: {0,3}(?:`{3,}|~{3,}|>|[-*+](?:[ \t]|\r?$)|\d{1,9}[.)](?:[ \t]|\r?$))| {4}|\t)/;
const FENCED_BLOCK = /^ {0,3}(?:`{3,}[^`\n]*(?:\n|$)|~{3,})/;

// Code and same-line `$$x$$` match first so the delimiters inside them are consumed, never read as openers.
const OPENER = new RegExp([
  /^ {0,3}(?<codeFence>`{3,}(?=[^`\n]*$)|~{3,})[\s\S]*?(?:\n {0,3}\k<codeFence>[`~]*[ \t]*$|(?![\s\S]))/,
  /^(?<bracket>[ \t]*)\\\[[\t ]*(?=\r?$)/,
  /\\[\\`]/,
  /(?<ticks>`+)(?!`)(?:(?!\n[ \t]*\n|\n[ \t]*\\\[[\t ]*$)[\s\S])*?[^`]\k<ticks>(?!`)/,
  /`+/,
  /^(?<indent> {0,3})(?<fence>\${2,})(?=[^$\n]*$)/,
  /\$\$[^\n`]*?\$\$/,
  /(?<trailing>\${2,})(?=[ \t]*\n[ \t]*\S)/,
].map(pattern => pattern.source).join('|'), 'gm');
const BRACKET_CLOSER = /\\\][\t ]*(?=\r?$)/gm;
const DOLLAR_CLOSER = /(`+)(?!`)[^\n]*?[^`\n]\1(?!`)|`+|(?<close>\${2,})/g;

// A noncharacter, so it does not occur in real text and means nothing to the block lexer.
const DOLLAR_MASK = '\uFDD0';

// Streamdown joins blocks by counting every `$$`, code included. Hiding the dollars yields its plain blocks.
function parseBlocksWithoutDollarJoins(source: string): string[] {
  if (!source.includes('$$') || source.includes(DOLLAR_MASK)) return parseMarkdownIntoBlocks(source).slice();
  return parseMarkdownIntoBlocks(source.replaceAll('$', DOLLAR_MASK)).map(block => block.replaceAll(DOLLAR_MASK, '$'));
}

type OpenMath = { kind: 'bracket' } | { kind: 'dollar'; width: number };

/** The equation still open after `block`, given the one open before it. */
function scanBlock(block: string, open: OpenMath | null, brackets: boolean): OpenMath | null {
  if (open?.kind === 'dollar' && FENCED_BLOCK.test(block)) return open;
  // A block entered inside an equation is formula text, whatever container it looks like.
  const contained = !open && CONTAINED_BLOCK.test(block);
  let position = 0;
  while (position < block.length) {
    const pattern: RegExp = !open ? OPENER : open.kind === 'bracket' ? BRACKET_CLOSER : DOLLAR_CLOSER;
    pattern.lastIndex = position;
    const match = pattern.exec(block);
    if (!match) break;
    position = pattern.lastIndex;
    const { bracket, indent, fence, trailing, close } = match.groups ?? {};
    if (open) {
      if (open.kind === 'bracket' || (close && close.length >= open.width)) open = null;
    } else if (bracket !== undefined) {
      if (brackets && !contained && bracket.length <= 3) open = { kind: 'bracket' };
    } else if (fence) {
      // List content is indented by at least two spaces; a shallower line has left the container.
      if (!contained || indent.length < 2) open = { kind: 'dollar', width: fence.length };
    } else if (trailing && !contained) {
      open = { kind: 'dollar', width: trailing.length };
    }
  }
  return open;
}

export function parseMarkdownBlocksWithMath(source: string): string[] {
  const blocks = parseBlocksWithoutDollarJoins(source);
  if (!source.includes('\\[') && !source.includes('$$')) return blocks;
  const result: string[] = [];
  let start = 0;
  let open: OpenMath | null = null;
  let brackets = true;
  for (let i = 0; i < blocks.length; i++) {
    open = scanBlock(blocks[i], open, brackets);
    if (open && i < blocks.length - 1) continue;
    if (open?.kind === 'bracket') {
      // No later `\]` exists, so this and every later `\[` is prose. Rescan for the `$$` equations it hid.
      brackets = false;
      open = null;
      i = start - 1;
      continue;
    }
    // An unclosed `$$` runs to the end of the document, as it does in the tokenizer.
    result.push(start === i ? blocks[i] : blocks.slice(start, i + 1).join(''));
    start = i + 1;
  }
  return result;
}
