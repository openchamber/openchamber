import type { Nodes } from 'mdast';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getMarkdownProcessingOptions } from '../markdown/streamdownPlugins';
import { uiBlockKey } from './answer';
import {
  askingTitle, asksSomethingOf, NO_EXTENSION_BLOCKS, parseUiBlock,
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

export function judgeReplyBlock(block: ReplyBlockSource, catalog: ReplyCatalog): ReplyBlockVerdict {
  const plain = parseUiBlock(block.program, true, true);
  if (plain.kind === 'ready' && plain.dropped.length === 0) return verdictOf(plain, NO_EXTENSION_BLOCKS);
  if (catalog.state !== 'ready') return { kind: catalog.state };
  return verdictOf(parseUiBlock(block.program, true, true, catalog.blocks), catalog.blocks);
}
