import { describe, expect, test as it } from 'bun:test';
import type { Paragraph, Root, RootContent } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { walkthroughExportFile } from './export';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { I18nParams } from '@/lib/i18n';
import type { WalkthroughHunk, WalkthroughResult } from './types';

const t = (key: string, params?: I18nParams) =>
  params ? `${key}(${Object.values(params).join(',')})` : key;

it('marks stale citations in the article in both formats', async () => {
  const item = result();
  item.walkthrough!.story = 'See [this change](#h1).';
  item.walkthrough!.references = { h1: 'missing-story-only' };
  for (const format of ['markdown', 'html'] as const) {
    expect(await (await walkthroughExportFile(item, format, t))!.text()).toContain('walkthrough.stop.staleShort');
  }
});

const toString = (node: Root | RootContent): string =>
  'value' in node ? node.value : 'children' in node ? node.children.map(toString).join('') : '';

const hunk = (id: string, path: string, body: string): WalkthroughHunk => ({
  id,
  path,
  oldPath: null,
  status: 'modified',
  scope: 'working',
  header: '@@ -1 +1 @@',
  newStart: 1,
  added: 1,
  deleted: 1,
  patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n${body}\n`,
});

const result = (overrides: Partial<WalkthroughResult> = {}): WalkthroughResult => ({
  source: { kind: 'working-tree', scope: 'all' },
  walkthrough: {
    title: 'Typed <img src=x onerror=alert(1)> math 日本語',
    focus: 'Callers get typed results.',
    chapters: [
      {
        id: 'c1',
        title: 'Types',
        icon: 'wrench',
        blurb: 'Signatures',
        stops: [
          {
            id: 's1',
            title: 'add takes numbers',
            hunkIds: ['math'],
            importance: 'critical',
            prose: 'Now typed.\n```\nnot a fence\n```\n</script><script>alert(2)</script> [x](javascript:alert(3))',
            observations: [{ kind: 'unproven', note: 'No test covers <b>sub</b>.' }],
          },
          { id: 's2', title: 'Removed helper', hunkIds: ['gone'], importance: 'context', prose: 'Gone now.' },
        ],
      },
      {
        id: 'c2',
        title: 'التوثيق',
        icon: 'doc',
        blurb: '',
        stops: [{ id: 's3', title: 'عنوان', hunkIds: ['readme', 'old'], importance: 'normal', prose: 'نص عربي' }],
      },
    ],
    routine: [{ path: 'package.json', note: 'Version bump.' }],
  },
  hunks: [
    hunk('math', 'src/math.ts', '-old\n+const s = "````";'),
    hunk('readme', 'docs/readme.md', '-a\n+b'),
    hunk('pkg', 'package.json', '-{"a":1}\n+{"a":2}'),
  ],
  hunkCount: 3,
  language: 'ar',
  ...overrides,
});

describe('walkthroughExportFile', () => {
  it('links the article to covered and uncovered patches and nests Markdown sections', async () => {
    const item = result();
    item.walkthrough!.story = '## Overview\n\nSee [both changes](#h1,h2) and **tests**.';
    item.walkthrough!.references = { h1: 'math', h2: 'pkg' };
    const html = await (await walkthroughExportFile(item, 'html', t))!.text();
    expect(html).toContain('<a href="#patch-1-0">both changes</a><a href="#patch-other-0"><sup>[2]</sup></a>');
    expect(html).toContain('<strong>tests</strong>');
    for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) {
      expect(html.split(`id="${target}"`)).toHaveLength(2);
    }
    expect(html).toContain('<details open id="patch-other-0"><summary>');
    const md = await (await walkthroughExportFile(item, 'markdown', t))!.text();
    expect(md).toContain('## walkthrough.story\n\n### Overview');
    expect(md).toContain('---\n\n## walkthrough.code');
    expect(md).toContain('#### 1. add takes numbers');
  });

  it('writes every stop in order with its warnings, code and the uncovered tail', async () => {
    const file = await walkthroughExportFile(result(), 'markdown', t);
    expect(file?.name).toBe('walkthrough-typed-img-src-x-onerror-alert-1-math-日本語.md');
    expect(file?.type).toContain('text/markdown');
    const text = await file!.text();
    const order = [
      '# Typed \\<img src=x onerror=alert(1)> math 日本語',
      'Callers get typed results.',
      '> walkthrough.stale.banner(2)',
      '## Types',
      'Signatures',
      '### 1. add takes numbers',
      '**walkthrough.importance.critical**',
      '- **walkthrough.observation.unproven:** No test covers \\<b>sub\\</b>.',
      '`src/math.ts`',
      '`````diff',
      '### 2. Removed helper',
      '> walkthrough.stop.staleAll',
      '## التوثيق',
      '### 3. عنوان',
      '> walkthrough.stop.stalePartial(1)',
      '`docs/readme.md`',
      '## walkthrough.uncovered.title(1)',
      '`package.json`',
      'Version bump.',
      '+{"a":2}',
    ];
    let cursor = 0;
    for (const part of order) {
      const found = text.indexOf(part, cursor);
      expect({ part, found: found >= 0 }).toEqual({ part, found: true });
      cursor = found + part.length;
    }
  });

  it('says once that every step is outdated, as the panel does', async () => {
    const gone = result({ hunks: [], hunkCount: 0 });
    for (const format of ['markdown', 'html'] as const) {
      const text = await (await walkthroughExportFile(gone, format, t, true))!.text();
      expect(text.split('walkthrough.outdated.title').length - 1).toBe(1);
      expect(text).toContain('walkthrough.outdated.description(3)');
      expect(text).not.toContain('walkthrough.stale.banner');
      expect(text).not.toContain('walkthrough.stop.');
      expect(text).toContain('Gone now.');
    }
    expect(await (await walkthroughExportFile(gone, 'markdown', t))!.text()).not.toContain('walkthrough.stop.noCode');
  });

  it('keeps model text from opening fences, HTML or links in Markdown', async () => {
    const text = await (await walkthroughExportFile(result(), 'markdown', t))!.text();
    expect(text).toContain('Now typed. \\`\\`\\` not a fence \\`\\`\\` \\</script>\\<script>alert(2)\\</script> \\[x](javascript:alert(3))');
    expect(text).toContain('`````diff\ndiff --git a/src/math.ts');
    expect(text).toContain('+const s = "````";\n`````');
  });

  it('writes a standalone HTML page where model text cannot run or load anything', async () => {
    const file = await walkthroughExportFile(result(), 'html', t);
    expect(file?.name.endsWith('.html')).toBe(true);
    const html = await file!.text();
    expect(html.startsWith('<!doctype html><html lang="ar" dir="rtl">')).toBe(true);
    expect(html).toContain('content="default-src \'none\'; style-src \'unsafe-inline\'"');
    expect(/<(script|img|link|iframe|b)\b/i.test(html)).toBe(false);
    expect(/<[^>]*\b(src|href(?!="#[\w-]+")|on\w+)=/i.test(html)).toBe(false);
    expect(html).toContain('&lt;/script&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('<span class="add" data-lines="     1"><span style="color:var(--md-token-storageModifier)">const </span>');
    expect(html).toContain('<h2 dir="auto">walkthrough.uncovered.title(1)</h2><p class="muted" dir="auto">Version bump.</p>');
    expect(html).toContain('<span class="path" dir="ltr">package.json</span>');
    expect(html.match(/<article id=/g)?.length).toBe(3);
  });

  it('keeps model prose literal in GFM: no emphasis, code or autolinks', async () => {
    const prose = 'Match foo*bar*baz and _x_ with `cmd`, see https://example.com/a_b. or www.example.org, after _https://example.net, mail dev@example.com';
    const file = await walkthroughExportFile(result({
      walkthrough: {
        title: 'T',
        focus: '',
        chapters: [{ id: 'c', title: 'C', icon: 'wrench', blurb: '', stops: [{ id: 's', title: 'S', hunkIds: [], importance: 'normal', prose }] }],
      },
      hunks: [],
      hunkCount: 0,
    }), 'markdown', t);
    const processor = unified().use(remarkParse).use(remarkGfm);
    const tree = processor.parse(await file!.text());
    const paragraph = tree.children.find((node): node is Paragraph => node.type === 'paragraph' && toString(node).startsWith('Match'));
    expect(paragraph && toString(paragraph)).toBe(prose);
    const kinds = new Set<string>();
    const visit = (node: Root | RootContent) => {
      kinds.add(node.type);
      if ('children' in node) node.children.forEach(visit);
    };
    visit(paragraph!);
    expect([...kinds].filter((kind) => !['paragraph', 'text', 'inlineCode'].includes(kind))).toEqual([]);
  });

  it('keeps a staged and a working edit of one file under their own headers', async () => {
    const staged: WalkthroughHunk = {
      ...hunk('staged', 'src/a.ts', '-one\n+two'),
      scope: 'staged',
      patch: 'diff --git a/src/a.ts b/src/a.ts\nindex 111..222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-one\n+two\n',
    };
    const working: WalkthroughHunk = {
      ...hunk('working', 'src/a.ts', '-two\n+three'),
      patch: 'diff --git a/src/a.ts b/src/a.ts\nindex 222..333 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-two\n+three\n',
    };
    const both = result({
      walkthrough: {
        title: 'T',
        focus: '',
        chapters: [{ id: 'c', title: 'C', icon: 'wrench', blurb: '', stops: [{ id: 's', title: 'S', hunkIds: ['staged', 'working'], importance: 'normal', prose: '' }] }],
      },
      hunks: [staged, working],
      hunkCount: 2,
    });
    const markdown = await (await walkthroughExportFile(both, 'markdown', t))!.text();
    expect(markdown).toContain(`\`\`\`diff\n${staged.patch}\`\`\``);
    expect(markdown).toContain(`\`\`\`diff\n${working.patch}\`\`\``);
    const html = await (await walkthroughExportFile(both, 'html', t))!.text();
    expect(html.match(/<pre /g)?.length).toBe(2);
    expect(html).not.toContain('index 111..222');
    expect(html).not.toContain('index 222..333');
    expect(html.match(/>two</g)?.length).toBe(2);
  });

  it('colours added and removed lines that start with ++ or -- as changes', async () => {
    const html = await (await walkthroughExportFile(result({
      hunks: [hunk('math', 'src/math.ts', '---count;\n+++count;')],
      hunkCount: 1,
    }), 'html', t))!.text();
    expect(/diff --git|--- a\/|[+]{3} b\/|@@/.test(html)).toBe(false);
    expect(html.replace(/<span style="[^"]*">([^<]*)<\/span>/g, '$1')).toContain('<span class="del" data-lines=" 1    ">--count;</span><span class="add" data-lines="     1">++count;</span>');
  });

  it('numbers both sides independently across gaps and ignores Git newline markers', async () => {
    const patch = '@@ -88,2 +90,3 @@ label\n kept\n-old\n\\ No newline at end of file\n+  indented\n+\n@@ -391,0 +394 @@\n+last\n';
    const html = await (await walkthroughExportFile(result({
      hunks: [{ ...hunk('math', 'sample.ocunknown', ''), patch }], hunkCount: 1,
    }), 'html', t))!.text();
    expect(html.match(/data-lines="[^"]*">[^<]*/g)).toEqual([
      'data-lines=" 88   90">kept',
      'data-lines=" 89     ">old',
      'data-lines="      91">  indented',
      'data-lines="      92">',
      'data-lines="     394">last',
    ]);
    expect(html).toContain('class="add gap"');
    expect(html).toContain('data-lines="      92"><br></span>');
    expect(html).not.toContain('No newline');
  });

  it('counts unprefixed blank context without treating trailing newlines as code', async () => {
    const patch = '@@ -1,3 +1,3 @@\n alpha\n\n-beta\n+changed\n\n';
    const html = await (await walkthroughExportFile(result({
      hunks: [{ ...hunk('math', 'sample.ocunknown', ''), patch }], hunkCount: 1,
    }), 'html', t))!.text();
    expect(html.match(/data-lines="[^"]*">[^<]*/g)).toEqual([
      'data-lines=" 1   1">alpha', 'data-lines=" 2   2">',
      'data-lines=" 3    ">beta', 'data-lines="     3">changed',
    ]);
  });

  it('embeds both app palettes, keeps TSX sides separate and escapes code', async () => {
    const body = '-/* removed\n+const view = <Button title="A & B" />;\n-*/\n+// </span><script>alert(1)</script>';
    const html = await (await walkthroughExportFile(result({
      hunks: [hunk('math', 'src/Button.tsx', body)], hunkCount: 1,
    }), 'html', t))!.text();
    for (const dark of [false, true]) {
      const { surface, syntax } = getDefaultTheme(dark).colors;
      expect(html).toContain(`--paper:${surface.background};`);
      expect(html).toContain(`--code:${syntax.base.background};`);
      expect(html).toContain(`--md-syntax-string:${syntax.base.string};`);
    }
    expect(html).toContain('var(--md-token-jsxTag)">Button');
    expect(html).toContain('var(--md-syntax-string)">"A &amp; B"');
    expect(html).toContain('var(--md-syntax-comment)">*/');
    expect(html).not.toContain('<script>');
  });

  it('retains plain rows for unknown formats and oversized lines', async () => {
    const long = 'a'.repeat(1500);
    const html = await (await walkthroughExportFile(result({
      hunks: [hunk('math', 'src/a.ts', `+${long}\n+const x = 1;`), hunk('pkg', 'data.ocunknown', '+<raw>')],
      hunkCount: 2,
    }), 'html', t))!.text();
    expect(html).toContain(`<span class="add" data-lines="     1">${long}</span>`);
    expect(html).toContain('var(--md-token-storageModifier)">const ');
    expect(html).toContain('<span class="add" data-lines="     1">&lt;raw&gt;</span>');
  });

  it('names a file by its exact path and survives a patch full of backtick runs', async () => {
    const path = 'docs/release  notes.md';
    const body = `+${'a`'.repeat(1_000_000)}`;
    const file = await walkthroughExportFile(result({
      walkthrough: { title: 'T', focus: '', chapters: [], routine: [{ path, note: '' }] },
      hunks: [hunk('notes', path, body)],
      hunkCount: 1,
    }), 'markdown', t);
    const tree = unified().use(remarkParse).use(remarkGfm).parse(await file!.text());
    const label = tree.children.find((node): node is Paragraph => node.type === 'paragraph' && node.children[0]?.type === 'inlineCode');
    expect(label && toString(label)).toBe(path);
    const code = tree.children.find((node) => node.type === 'code');
    expect(code && toString(code)).toBe(hunk('notes', path, body).patch.replace(/\n$/, ''));
  });

  it('exports nothing for a result without a walkthrough', async () => {
    expect(await walkthroughExportFile(result({ walkthrough: null }), 'markdown', t)).toBeNull();
    expect(await walkthroughExportFile(result({ walkthrough: null }), 'html', t)).toBeNull();
  });
});
