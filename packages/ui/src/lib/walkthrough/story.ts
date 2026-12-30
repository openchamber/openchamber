import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Nodes } from 'mdast';
import type { Walkthrough, WalkthroughHunk } from './types';

export interface StorySpan {
  text: string;
  style?: 'strong' | 'emphasis' | 'code';
  aliases?: string[];
}

function spans(node: Nodes, style?: StorySpan['style']): StorySpan[] {
  switch (node.type) {
    case 'text': return [{ text: node.value, style }];
    case 'break': return [{ text: '\n' }];
    case 'inlineCode':
    case 'code': return [{ text: node.value, style: 'code' }];
    case 'image': return [{ text: node.alt ?? '' }];
    case 'link': {
      const text = node.children.flatMap(child => spans(child)).map(part => part.text).join('');
      return /^#h\d+(?:,h\d+)*$/.test(node.url)
        ? [{ text, style, aliases: node.url.slice(1).split(',') }]
        : [{ text, style }];
    }
    default:
      return 'children' in node
        ? node.children.flatMap(child => spans(child, node.type === 'strong' || node.type === 'emphasis' ? node.type : style))
        : [];
  }
}

export type StoryBlock = { kind: 'diagram' } | { kind: 'heading' | 'paragraph'; parts: StorySpan[]; text: string };

export function storyBlocks({ story, diagram }: Walkthrough): StoryBlock[] {
  if (!story) return [];
  const blocks: StoryBlock[] = [];
  let placed = false;
  const addDiagram = () => {
    if (!placed && diagram?.length) {
      blocks.push({ kind: 'diagram' });
      placed = true;
    }
  };
  for (const [index, section] of story.split('[[diagram]]').entries()) {
    if (index) addDiagram();
    for (const node of fromMarkdown(section).children) {
      const parts = spans(node);
      const text = parts.map(part => part.text).join('');
      if (text.trim()) blocks.push({ kind: node.type === 'heading' ? 'heading' : 'paragraph', parts, text });
    }
  }
  addDiagram();
  return blocks;
}

export function resolveCitation(aliases: string[], references: Walkthrough['references'], hunks: ReadonlyMap<string, WalkthroughHunk>) {
  const ids = new Set<string>();
  for (const alias of aliases) {
    const id = references?.[alias];
    if (!id || !hunks.has(id)) return null;
    ids.add(id);
  }
  return Array.from(hunks.values()).filter(hunk => ids.has(hunk.id));
}
