import { importWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import type { RenderOptions, RenderResult } from 'pele/lazy';

type Mode = 'svg' | 'ascii';
type Pele = typeof import('pele/lazy');
type SvgRenderer = {
  render: (source: string, options: RenderOptions) => RenderResult;
  purifier: typeof import('dompurify').default;
};
export type MermaidRenderer = SvgRenderer | Pick<typeof import('beautiful-mermaid'), 'renderMermaidASCII'>;

let ascii: MermaidRenderer | undefined;
let core: Pele | undefined;
let svg: SvgRenderer | undefined;

function diagramType(source: string) {
  try { return core?.detectType(source); } catch { return null; }
}

function renderSvg(pele: Pele, source: string, options: RenderOptions) {
  try {
    return pele.render(source, options);
  } catch (error) {
    if (!(error instanceof pele.PeleError) || error.code !== 'syntax') throw error;
    if (error.type === 'flowchart') {
      const quoted = source.replace(/(\b[\w-]+\()([^"\n()]*\[[^"\n()]*\][^"\n()]*)\)/g, '$1"$2")');
      if (quoted !== source) return pele.render(quoted, options);
    }
    if (error.type !== 'sequence') throw error;
    const escaped = source.replace(/(^[ \t]*(?:participant|actor)[ \t]+|[-)>+][ \t]*|^[ \t]*(?=end[ \t]*[-<]))(end)(?=[ \t]*(?:[-<:)]|as\b|$))/gim,
      (_, prefix: string, name: string) => `${prefix}#${name.charCodeAt(0)};${name.slice(1)}`);
    if (escaped === source) throw error;
    return pele.render(escaped, options);
  }
}

export function loadedMermaidRenderer(mode: Mode, source: string) {
  if (mode === 'ascii') return ascii;
  const type = diagramType(source);
  return type && !core?.registered(type) ? undefined : svg;
}

export async function loadMermaidRenderer(mode: Mode, source: string) {
  if (mode === 'ascii') {
    ascii ??= await importWithChunkRecovery(() => import('beautiful-mermaid'));
    return;
  }
  const [pele, purifier] = await Promise.all([
    importWithChunkRecovery(() => import('pele/lazy')),
    importWithChunkRecovery(() => import('dompurify')),
  ]);
  core = pele;
  const type = diagramType(source);
  if (type) await importWithChunkRecovery(() => pele.load(type));
  svg ??= { render: (source, options) => renderSvg(pele, source, options), purifier: purifier.default };
}
