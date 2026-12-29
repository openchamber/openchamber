import { getFiletypeFromFileName } from '@pierre/diffs';
import '@/lib/shiki/diffsHighlighter';
import type { ExportLine } from './export';
import {
  highlightsLanguage, highlightsLineHtml, loadHighlights, MAX_HIGHLIGHTED_LINE_LENGTH,
} from '@/components/chat/markdown/highlightsEngine';

export async function loadPatchHighlighter() {
  const highlights = await loadHighlights();
  if (!highlights) return;

  return (path: string, lines: ExportLine[]) => {
    const lang = highlightsLanguage(highlights, getFiletypeFromFileName(path));
    const rendered = new Map<number, string>();
    if (lang === 'text') return rendered;

    // Parse each side separately so deleted delimiters cannot affect the new code.
    const paint = (indices: number[], old: boolean) => {
      if (!indices.length || (old && !indices.some(i => lines[i].kind === 'del'))) return;
      const code = indices.map(i => lines[i].text).join('\n');
      const rows = highlightsLineHtml({ highlights, lang, code });
      if (rows.length !== indices.length) return;
      indices.forEach((i, index) => {
        if (!old || lines[i].kind === 'del') rendered.set(i, rows[index]);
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
      if (line.text.length > MAX_HIGHLIGHTED_LINE_LENGTH) return flush();
      if (line.gap) flush();
      if (line.kind !== 'add') before.push(i);
      if (line.kind !== 'del') after.push(i);
    });
    flush();
    return rendered;
  };
}
