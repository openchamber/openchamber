import type { WalkthroughEdge } from './types';

function label(text: string) {
  return text.replaceAll('<=', '≤').replaceAll('>=', '≥').replaceAll('!=', '≠')
    .replaceAll('<', '＜').replaceAll('>', '＞')
    .replace(/[^\p{L}\p{M}\p{N} .,:!?/’'()_+≤≥≠=＜＞%−-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function wrap(text: string) {
  const lines: string[] = [];
  for (const word of label(text).split(' ')) {
    const last = lines.at(-1);
    if (last && last.length + word.length < 13) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  return lines.join('<br/>');
}

export function diagramSource(edges: WalkthroughEdge[]) {
  const names = new Map<string, string>();
  const lines = ['flowchart TD'];
  const node = (name: string) => {
    const previous = names.get(name);
    if (previous) return previous;
    const id = `n${names.size}`;
    names.set(name, id);
    const fork = edges.filter((edge) => edge.from === name).length > 1;
    lines.push(fork ? `  ${id}{"${wrap(name)}"}` : `  ${id}["${wrap(name)}"]`);
    return id;
  };
  for (const { from, to, when } of edges) {
    const condition = wrap(when);
    const start = node(from);
    const end = node(to);
    lines.push(`  ${start} -->${condition ? `|"${condition}"|` : ''} ${end}`);
  }
  return lines.join('\n');
}
