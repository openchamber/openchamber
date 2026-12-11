import type { PhrasingContent, Root, RootContent } from 'mdast';

const rawTagDepth = (html: string): number => {
  let depth = 0;
  for (const tag of html.matchAll(/<(\/?)(a|code)\b[^>]*?(\/?)>/gi)) {
    if (tag[3]) continue;
    depth += tag[1] ? -1 : 1;
  }
  return depth;
};

const SKIPPED: ReadonlySet<string> = new Set(['link', 'linkReference', 'inlineCode', 'code', 'html', 'definition', 'math', 'inlineMath']);

export function replaceProseText(tree: Root, split: (value: string) => PhrasingContent[] | null): void {
  const walk = (node: Root | RootContent): void => {
    if (SKIPPED.has(node.type) || !('children' in node)) return;
    const children: RootContent[] = node.children;
    let rawDepth = 0;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type === 'html') { rawDepth = Math.max(0, rawDepth + rawTagDepth(child.value)); continue; }
      if (rawDepth > 0) continue;
      if (child.type !== 'text') { walk(child); continue; }
      const parts = split(child.value);
      if (!parts) continue;
      children.splice(i, 1, ...parts);
      i += parts.length - 1;
    }
  };
  walk(tree);
}
