import type { Nodes } from 'mdast';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getMarkdownProcessingOptions } from '../markdown/streamdownPlugins';
import { NO_EXTENSION_BLOCKS, blockSummary, parseUiBlock } from './catalog';
import { fenceReplyUiBlocks, mayHoldUiBlock, replyUiBlockProgram } from './taggedBlocks';

const transcriptTree = (markdown: string): Nodes => {
  const processor = unified().use(remarkParse).use(getMarkdownProcessingOptions(false, isVSCodeRuntime(), false).remarkPlugins ?? []);
  const tree = processor.parse(markdown);
  processor.runSync(tree, markdown);
  return tree;
};

export function readableReplyText(text: string): string {
  if (!mayHoldUiBlock(text)) return text;
  const markdown = fenceReplyUiBlocks(text);
  const summaries: string[] = [];
  let prose = '';
  let hasProse = false;
  let cursor = 0;
  const visit = (node: Nodes) => {
    if (node.type === 'code' && (node.lang === 'openui-lang' || (!node.lang && mayHoldUiBlock(node.value)))) {
      const parsed = parseUiBlock(replyUiBlockProgram(node.value, node.meta), true, true, NO_EXTENSION_BLOCKS, node.lang === 'openui-lang');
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
