import { type I18nKey, type I18nParams, type Locale, LOCALES, getLocaleDirection } from '@/lib/i18n';
import { buildWalkthroughView, groupHunksByFile, mergeRunPatch, walkthroughFileIdentity } from './model';
import type { WalkthroughEdge, WalkthroughHunk, WalkthroughObservationKind, WalkthroughResult } from './types';
import { diagramSource } from './diagram';
import { resolveCitation, storyBlocks, type StoryBlock } from './story';
import { OPEN_CHAMBER_LOGO_ART } from '@/components/ui/openChamberLogoArt';
import type { loadPatchHighlighter } from './exportHighlight';

export type WalkthroughExportFormat = 'markdown' | 'html';

type Translate = (key: I18nKey, params?: I18nParams) => string;

interface ExportRun {
  anchor: string;
  added: number;
  deleted: number;
  path: string;
  note: string | null;
  patch: string;
}

interface ExportStop {
  position: number;
  title: string;
  tag: string | null;
  prose: string;
  observations: Array<{ label: string; note: string }>;
  warnings: string[];
  runs: ExportRun[];
}

interface ExportDocument {
  labels: { story: string; code: string; walkthrough: string };
  targets: Map<string, string>;
  title: string;
  focus: string;
  story: StoryBlock[];
  diagram?: WalkthroughEdge[];
  staleNotice: string[];
  chapters: Array<{ title: string; blurb: string; stops: ExportStop[] }>;
  uncovered: { title: string; runs: ExportRun[] } | null;
  language: Locale | null;
}

const OBSERVATION_LABEL_KEY = {
  decision: 'walkthrough.observation.decision',
  cost: 'walkthrough.observation.cost',
  limitation: 'walkthrough.observation.limitation',
  asymmetry: 'walkthrough.observation.asymmetry',
  unproven: 'walkthrough.observation.unproven',
} as const satisfies Record<WalkthroughObservationKind, I18nKey>;

const toRuns = (targets: Map<string, string>, section: string, hunks: WalkthroughHunk[], notes?: ReadonlyMap<string, string>): ExportRun[] => {
  const noted = new Set<string>();
  return groupHunksByFile(hunks).map((run, index) => {
    const identity = walkthroughFileIdentity(run.hunks[0]);
    const note = noted.has(identity) ? null : notes?.get(identity) ?? null;
    noted.add(identity);
    const anchor = `patch-${section}-${index}`;
    let added = 0;
    let deleted = 0;
    for (const hunk of run.hunks) {
      if (!targets.has(hunk.id)) targets.set(hunk.id, anchor);
      added += hunk.added;
      deleted += hunk.deleted;
    }
    return { anchor, added, deleted, path: run.path, note, patch: mergeRunPatch(run.hunks) };
  });
};

const buildDocument = (result: WalkthroughResult, t: Translate, fullyOutdated: boolean): ExportDocument | null => {
  const view = buildWalkthroughView(result);
  if (!view) return null;
  const targets = new Map<string, string>();
  return {
    labels: { story: t('walkthrough.story'), code: t('walkthrough.code'), walkthrough: t('walkthrough.action.open') },
    targets,
    title: view.walkthrough.title,
    focus: view.walkthrough.focus,
    story: storyBlocks(view.walkthrough).map(block => {
      if (block.kind === 'diagram') return block;
      let stale = false;
      const parts = block.parts.map(part => {
        if (!part.aliases) return part;
        const cited = resolveCitation(part.aliases, view.walkthrough.references, view.hunksById);
        if (!cited) stale = true;
        return { ...part, aliases: cited?.map(hunk => hunk.id) };
      });
      if (stale) parts.push({ text: ` (${t('walkthrough.stop.staleShort')})` });
      return { ...block, parts, text: parts.map(part => part.text).join('') };
    }),
    diagram: view.walkthrough.diagram,
    staleNotice: fullyOutdated
      ? [t('walkthrough.outdated.title'), t('walkthrough.outdated.description', { count: view.staleStopCount })]
      : view.isStale ? [t('walkthrough.stale.banner', { count: view.staleStopCount })] : [],
    chapters: view.chapters.map(({ chapter, stops }) => ({
      title: chapter.title,
      blurb: chapter.blurb,
      stops: stops.map((stopView) => {
        const warnings: string[] = [];
        if (stopView.isStale && !fullyOutdated) {
          warnings.push(stopView.hunks.length === 0
            ? t('walkthrough.stop.staleAll')
            : t('walkthrough.stop.stalePartial', { count: stopView.missingHunkIds.length }));
        }
        if (stopView.hunks.length === 0 && !stopView.isStale) warnings.push(t('walkthrough.stop.noCode'));
        return {
          position: stopView.position,
          title: stopView.stop.title,
          tag: stopView.stop.importance === 'critical'
            ? t('walkthrough.importance.critical')
            : stopView.stop.importance === 'context' ? t('walkthrough.importance.context') : null,
          prose: stopView.stop.prose,
          observations: (stopView.stop.observations ?? []).map((observation) => ({
            label: t(OBSERVATION_LABEL_KEY[observation.kind]),
            note: observation.note,
          })),
          warnings,
          runs: toRuns(targets, String(stopView.position), stopView.hunks),
        };
      }),
    })),
    uncovered: view.uncoveredHunks.length > 0
      ? { title: t('walkthrough.uncovered.title', { count: view.uncoveredHunks.length }), runs: toRuns(targets, 'other', view.uncoveredHunks, view.routineNotes) }
      : null,
    language: LOCALES.find((locale) => locale === result.language) ?? null,
  };
};

const singleLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const longestBacktickRun = (text: string): number => {
  let longest = 0;
  for (const run of text.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
  return longest;
};

const markdownCodeSpan = (text: string): string => {
  const fence = '`'.repeat(longestBacktickRun(text) + 1);
  const padded = text.startsWith('`') || text.endsWith('`') ? ` ${text} ` : text;
  return `${fence}${padded}${fence}`;
};

const AUTOLINK_CANDIDATE = /(?:(?<![a-z\d])[a-z][a-z\d+.-]*:\/\/|(?<![a-z\d])www\.)[^\s<]*[^\s<.,:;!?'")\]*_~]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

const escapeMarkdownText = (text: string): string => text.replace(/[\\`*_~<&[]/g, '\\$&');

const markdownInline = (text: string): string => {
  const line = singleLine(text);
  let output = '';
  let cursor = 0;
  for (const match of line.matchAll(AUTOLINK_CANDIDATE)) {
    output += `${escapeMarkdownText(line.slice(cursor, match.index))}${markdownCodeSpan(match[0])}`;
    cursor = match.index + match[0].length;
  }
  return output + escapeMarkdownText(line.slice(cursor));
};

const markdownParagraph = (text: string): string => {
  const escaped = markdownInline(text);
  const numbered = /^(\d+)([.)])/.exec(escaped);
  if (numbered) return `${numbered[1]}\\${numbered[2]}${escaped.slice(numbered[0].length)}`;
  return /^[#>+\-=|]/.test(escaped) ? `\\${escaped}` : escaped;
};

const markdownHeading = (level: number, text: string): string =>
  `${'#'.repeat(level)} ${markdownInline(text).replace(/#$/, '\\#')}`;

const markdownRuns = (runs: ExportRun[]): string[] => runs.flatMap((run) => {
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(run.patch) + 1));
  return [
    markdownCodeSpan(run.path.replace(/[\r\n]+/g, ' ')),
    ...(run.note ? [markdownParagraph(run.note)] : []),
    `${fence}diff\n${run.patch.replace(/\n$/, '')}\n${fence}`,
  ];
});

const toMarkdown = (doc: ExportDocument): string => {
  const blocks: string[] = [markdownHeading(1, doc.title)];
  if (doc.story.length) {
    if (doc.staleNotice.length) blocks.push(doc.staleNotice.map(line => `> ${markdownInline(line)}`).join('\n>\n'));
    blocks.push(markdownHeading(2, doc.labels.story));
  }
  for (const block of doc.story) {
    if (block.kind === 'diagram') {
      if (doc.diagram?.length) blocks.push('```mermaid\n' + diagramSource(doc.diagram) + '\n```');
    } else blocks.push(block.kind === 'heading' ? markdownHeading(3, block.text) : markdownParagraph(block.text));
  }
  if (doc.story.length) blocks.push('---', markdownHeading(2, doc.labels.code));
  if (doc.focus) blocks.push(markdownParagraph(doc.focus));
  if (!doc.story.length && doc.staleNotice.length) blocks.push(doc.staleNotice.map(line => `> ${markdownInline(line)}`).join('\n>\n'));
  const level = doc.story.length ? 3 : 2;
  for (const chapter of doc.chapters) {
    blocks.push(markdownHeading(level, chapter.title));
    if (chapter.blurb) blocks.push(markdownParagraph(chapter.blurb));
    for (const stop of chapter.stops) {
      blocks.push(markdownHeading(level + 1, `${stop.position}. ${stop.title}`));
      if (stop.tag || stop.prose) blocks.push([stop.tag && `**${markdownInline(stop.tag)}**`, markdownParagraph(stop.prose)].filter(Boolean).join(' · '));
      if (stop.observations.length > 0) {
        blocks.push(stop.observations.map((observation) => `> - **${markdownInline(observation.label)}:** ${markdownInline(observation.note)}`).join('\n'));
      }
      blocks.push(...stop.warnings.map((warning) => `> ${markdownInline(warning)}`));
      blocks.push(...markdownRuns(stop.runs));
    }
  }
  if (doc.uncovered) {
    blocks.push('---', markdownHeading(level, doc.uncovered.title));
    blocks.push(...markdownRuns(doc.uncovered.runs));
  }
  return `${blocks.join('\n\n')}\n`;
};

const escapeHtml = (text: string): string => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

export interface ExportLine {
  kind: 'add' | 'del' | 'ctx';
  text: string;
  old: number | '';
  current: number | '';
  gap: boolean;
}

const diffLines = (patch: string): ExportLine[] => {
  const rows: ExportLine[] = [];
  let old: number | undefined;
  let current = 0;
  let oldEnd = 0;
  let currentEnd = 0;
  let gap = false;
  for (const line of patch.split('\n')) {
    const header = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line);
    if (header) {
      old = Number(header[1]);
      oldEnd = old + Number(header[2] ?? 1);
      current = Number(header[3]);
      currentEnd = current + Number(header[4] ?? 1);
      gap = rows.length > 0;
      continue;
    }
    if (old === undefined) continue;
    // diff.suppressBlankEmpty omits the space on blank context lines.
    // Only count those inside the hunk, never the patch's trailing newlines.
    if (line === '' ? old >= oldEnd || current >= currentEnd : !/^[ +-]/.test(line)) continue;
    const kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'ctx';
    rows.push({ kind, text: line.slice(1), old: kind === 'add' ? '' : old++, current: kind === 'del' ? '' : current++, gap });
    gap = false;
  }
  return rows;
};

type PatchHighlighter = Awaited<ReturnType<typeof loadPatchHighlighter>>;

const htmlRuns = (runs: ExportRun[], highlight: PatchHighlighter): string => runs.map((run) => {
  const rows = diffLines(run.patch);
  let painted: Map<number, string> | undefined;
  try {
    painted = highlight?.(run.path, rows);
  } catch {
    // A lexer failure leaves the original escaped patch intact.
  }
  const width = rows.reduce((max, row) => Math.max(max, String(row.old).length, String(row.current).length), 2);
  const lines = rows
    .map(({ kind, old, current, text, gap }, index) => {
      const numbers = `${String(old).padStart(width)}  ${String(current).padStart(width)}`;
      // Browsers omit empty blocks from a copied selection.
      const content = text ? painted?.get(index) ?? escapeHtml(text) : '<br>';
      return `<span class="${kind}${gap ? ' gap' : ''}" data-lines="${numbers}">${content}</span>`;
    })
    .join('');
  return [
    run.note ? `<p class="muted" dir="auto">${escapeHtml(run.note)}</p>` : '',
    `<details open id="${run.anchor}"><summary><span class="path" dir="ltr">${escapeHtml(run.path)}</span>`,
    `<span class="counts" dir="ltr"><span>+${run.added}</span> <span>−${run.deleted}</span></span></summary>`,
    `<pre dir="ltr"><code>${lines}</code></pre></details>`,
  ].join('');
}).join('');

const htmlDiagram = async (edges: WalkthroughEdge[]) => {
  const source = diagramSource(edges);
  const relationships = `<ul>${edges.map(({ from, to, when }) =>
    `<li dir="ltr"><bdi>${escapeHtml(from)}</bdi> ${when ? `(${escapeHtml(when)}) ` : ''}→ <bdi>${escapeHtml(to)}</bdi></li>`).join('')}</ul>`;
  try {
    const { loadMermaidRenderer, loadedMermaidRenderer, renderCleanDiagram } = await import('@/components/chat/markdown/mermaidRenderers');
    await loadMermaidRenderer('svg', source);
    const renderer = loadedMermaidRenderer('svg', source);
    if (renderer && 'render' in renderer) {
      const { root } = renderCleanDiagram(renderer, source, 680);
      if (root) return `<figure dir="ltr">${root.outerHTML}</figure>`;
    }
  } catch {
    return relationships;
  }
  return relationships;
};

const htmlNavigation = (doc: ExportDocument) => {
  const links = doc.chapters.map((chapter, index) =>
    `<a class="chapter" href="#chapter-${index}"><bdi>${escapeHtml(chapter.title)}</bdi></a>` +
    chapter.stops.map(stop => `<a href="#step-${stop.position}"><span class="num">${stop.position}</span><bdi>${escapeHtml(stop.title)}</bdi></a>`).join('')
  ).join('');
  const mark = OPEN_CHAMBER_LOGO_ART;
  return `<nav><a class="brand" href="#top"><svg aria-hidden="true" width="24" height="24" viewBox="-52 -52 104 104" fill="none" stroke="currentColor" stroke-width="4"><path d="${[...mark.shell, ...mark.tiers].join(' ')}"/></svg>OpenChamber</a>
    ${doc.story.length ? `<a class="section" href="#story">${escapeHtml(doc.labels.story)}</a>` : ''}
    <a class="section" href="#code">${escapeHtml(doc.labels.code)}</a>
    ${links}${doc.uncovered ? `<a class="chapter" href="#other">${escapeHtml(doc.uncovered.title)}</a>` : ''}</nav>`;
};

const toHtml = async (doc: ExportDocument) => {
  const [{ HTML_STYLE }, highlight] = await Promise.all([
    import('./exportStyle'),
    import('./exportHighlight').then(module => module.loadPatchHighlighter()).catch(() => undefined),
  ]);
  const body: string[] = [`<header><div class="label">${escapeHtml(doc.labels.walkthrough)}</div><h1 dir="auto">${escapeHtml(doc.title)}</h1></header>`];
  if (doc.staleNotice.length > 0) body.push(`<p class="warn" dir="auto">${doc.staleNotice.map(escapeHtml).join('<br>')}</p>`);
  if (doc.story.length) body.push('<section id="story">');
  for (const block of doc.story) {
    if (block.kind === 'diagram') {
      if (doc.diagram?.length) body.push(await htmlDiagram(doc.diagram));
    } else {
      const tag = block.kind === 'heading' ? 'h2' : 'p';
      const content = block.parts.map(part => {
        const text = escapeHtml(part.text);
        const style = part.style === 'emphasis' ? 'em' : part.style;
        const label = style ? `<${style}>${text}</${style}>` : text;
        const targets = new Set(part.aliases?.map(id => doc.targets.get(id)).filter(Boolean));
        return [...targets].map((target, index) => `<a href="#${target}">${index ? `<sup>[${index + 1}]</sup>` : label}</a>`).join('') || label;
      }).join('');
      body.push(`<${tag} dir="auto">${content}</${tag}>`);
    }
  }
  if (doc.story.length) body.push('</section>');
  body.push(`<header id="code"><div class="label">${escapeHtml(doc.labels.code)}</div>`);
  if (doc.focus) body.push(`<p dir="auto">${escapeHtml(doc.focus)}</p>`);
  body.push('</header>');
  for (const [index, chapter] of doc.chapters.entries()) {
    body.push(`<section id="chapter-${index}">`, `<h2 dir="auto">${escapeHtml(chapter.title)}</h2>`);
    if (chapter.blurb) body.push(`<p class="muted" dir="auto">${escapeHtml(chapter.blurb)}</p>`);
    for (const stop of chapter.stops) {
      body.push(
        `<article id="step-${stop.position}">`,
        `<h3 dir="auto"><span class="num">${stop.position}</span>${escapeHtml(stop.title)}${stop.tag ? `<span class="tag">${escapeHtml(stop.tag)}</span>` : ''}</h3>`,
      );
      if (stop.prose) body.push(`<p dir="auto">${escapeHtml(stop.prose)}</p>`);
      if (stop.observations.length > 0) {
        body.push(`<ul class="obs">${stop.observations.map((observation) => `<li dir="auto"><span class="tag">${escapeHtml(observation.label)}</span>${escapeHtml(observation.note)}</li>`).join('')}</ul>`);
      }
      body.push(...stop.warnings.map((warning) => `<p class="warn" dir="auto">${escapeHtml(warning)}</p>`));
      body.push(htmlRuns(stop.runs, highlight), '</article>');
    }
    body.push('</section>');
  }
  if (doc.uncovered) {
    body.push('<section id="other">', `<h2 dir="auto">${escapeHtml(doc.uncovered.title)}</h2>`, htmlRuns(doc.uncovered.runs, highlight), '</section>');
  }
  const languageAttributes = doc.language ? ` lang="${doc.language}" dir="${getLocaleDirection(doc.language)}"` : '';
  return [
    `<!doctype html><html${languageAttributes}><head><meta charset="utf-8">`,
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(singleLine(doc.title))}</title>`,
    `<style>${HTML_STYLE}</style>`,
    `</head><body id="top">${htmlNavigation(doc)}<main>${body.join('')}</main></body></html>\n`,
  ].join('');
};

const fileBaseName = (title: string): string => {
  const words = title.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+/, '');
  const slug = Array.from(words).slice(0, 60).join('').replace(/-+$/, '');
  return slug ? `walkthrough-${slug}` : 'walkthrough';
};

export const walkthroughExportFile = async (
  result: WalkthroughResult,
  format: WalkthroughExportFormat,
  t: Translate,
  fullyOutdated = false,
): Promise<File | null> => {
  const doc = buildDocument(result, t, fullyOutdated);
  if (!doc) return null;
  const name = fileBaseName(doc.title);
  return format === 'markdown'
    ? new File([toMarkdown(doc)], `${name}.md`, { type: 'text/markdown' })
    : new File([await toHtml(doc)], `${name}.html`, { type: 'text/html' });
};
