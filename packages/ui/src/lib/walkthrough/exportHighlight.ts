import { getFiletypeFromFileName } from '@pierre/diffs';
import '@/lib/shiki/diffsHighlighter';
import {
  highlightsLanguage, highlightsLineHtml, loadHighlights, MAX_HIGHLIGHTED_LINE_LENGTH,
} from '@/components/chat/markdown/highlightsEngine';

export async function loadPatchHighlighter() {
  const highlights = await loadHighlights();
  if (!highlights) return;

  return (path: string, lines: string[], classes: string[]) => {
    const lang = highlightsLanguage(highlights, getFiletypeFromFileName(path));
    const rendered = new Map<number, string>();
    if (lang === 'text') return rendered;

    // Parse each side separately so deleted delimiters cannot affect the new code.
    const paint = (indices: number[], old: boolean) => {
      if (!indices.length || (old && !indices.some(i => lines[i][0] === '-'))) return;
      const code = indices.map(i => lines[i].slice(1)).join('\n');
      const rows = highlightsLineHtml({ highlights, lang, code });
      if (rows.length !== indices.length) return;
      indices.forEach((i, index) => {
        if (!old || lines[i][0] === '-') rendered.set(i, lines[i][0] + rows[index]);
      });
    };
    let before: number[] = [];
    let after: number[] = [];
    const flush = () => {
      paint(before, true);
      paint(after, false);
      before = [];
      after = [];
    };
    lines.forEach((line, i) => {
      if (classes[i] === 'meta') return;
      if (classes[i] === 'hunk' || line.length > MAX_HIGHLIGHTED_LINE_LENGTH + 1) return flush();
      if (line[0] === ' ' || line[0] === '-') before.push(i);
      if (line[0] === ' ' || line[0] === '+') after.push(i);
    });
    flush();
    return rendered;
  };
}
