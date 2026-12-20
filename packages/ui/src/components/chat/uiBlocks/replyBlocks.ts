import type { Nodes } from 'mdast';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getMarkdownProcessingOptions } from '../markdown/streamdownPlugins';
import { uiBlockKey } from './answer';
import {
  askingTitle, asksSomethingOf, blockSummary, NO_EXTENSION_BLOCKS, parseUiBlock,
  type ExtensionBlocks, type UiBlockParse,
} from './catalog';
import { fenceReplyUiBlocks, mayHoldUiBlock, replyUiBlockProgram } from './taggedBlocks';

const transcriptTree = (markdown: string): Nodes => {
  const processor = unified().use(remarkParse).use(getMarkdownProcessingOptions(false, isVSCodeRuntime(), false).remarkPlugins ?? []);
  const tree = processor.parse(markdown);
  processor.runSync(tree, markdown);
  return tree;
};

export type ReplyBlockSource = {
  code: string;
  program: string;
  key: string;
};

export function replyBlocksIn(text: string): ReplyBlockSource[] {
  if (!mayHoldUiBlock(text)) return [];
  const blocks: ReplyBlockSource[] = [];
  const visit = (node: Nodes) => {
    if (node.type === 'code') {
      if (node.lang === 'openui-lang') {
        const code = node.value ? `${node.value}\n` : '';
        blocks.push({ code, program: replyUiBlockProgram(code, node.meta), key: uiBlockKey(code) });
      }
      return;
    }
    if ('children' in node) for (const child of node.children) visit(child);
  };
  visit(transcriptTree(fenceReplyUiBlocks(text)));
  return blocks;
}

export function readableReplyText(text: string): string {
  if (!mayHoldUiBlock(text)) return text;
  const markdown = fenceReplyUiBlocks(text);
  const summaries: string[] = [];
  let prose = '';
  let hasProse = false;
  let cursor = 0;
  const visit = (node: Nodes) => {
    if (node.type === 'code' && (node.lang === 'openui-lang' || (!node.lang && mayHoldUiBlock(node.value)))) {
      const parsed = parseUiBlock(replyUiBlockProgram(node.value, node.meta), true, true);
      if (node.lang || parsed.kind === 'ready') {
        prose += markdown.slice(cursor, node.position?.start.offset);
        cursor = node.position?.end.offset ?? cursor;
        if (parsed.kind === 'ready') summaries.push(blockSummary(parsed.root));
        return;
      }
    }
    if ('value' in node && node.value.trim()) hasProse = true;
    if ('children' in node) for (const child of node.children) visit(child);
  };
  visit(transcriptTree(markdown));
  if (cursor === 0) return text;
  return hasProse ? (prose + markdown.slice(cursor)).trim() : summaries.filter(Boolean).join(' · ');
}

export type ReplyCatalog = { state: 'ready'; blocks: ExtensionBlocks } | { state: 'checking' | 'unknown' };

export const NO_CATALOG: ReplyCatalog = { state: 'ready', blocks: NO_EXTENSION_BLOCKS };

export type ReplyBlockVerdict =
  | { kind: 'asks'; title: string | null }
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'unknown' };

const verdictOf = (parsed: UiBlockParse, extensions: ExtensionBlocks): ReplyBlockVerdict => (
  parsed.kind === 'ready' && asksSomethingOf(parsed.root, extensions)
    ? { kind: 'asks', title: askingTitle(parsed.root, extensions) }
    : { kind: 'none' }
);

export function findInvalidReplyBlocks(text: string, blocks: ExtensionBlocks): { key: string; errors: string[] }[] {
  return replyBlocksIn(text).flatMap((block) => {
    const parsed = parseUiBlock(block.program, true, true, blocks);
    return parsed.kind === 'invalid' ? [{ key: block.key, errors: parsed.errors }] : [];
  });
}

export function judgeReplyBlock(block: ReplyBlockSource, catalog: ReplyCatalog): ReplyBlockVerdict {
  const plain = parseUiBlock(block.program, true, true);
  if (plain.kind === 'ready' && plain.dropped.length === 0) return verdictOf(plain, NO_EXTENSION_BLOCKS);
  if (catalog.state !== 'ready') return { kind: catalog.state };
  return verdictOf(parseUiBlock(block.program, true, true, catalog.blocks), catalog.blocks);
}
