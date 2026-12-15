import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { List, Root } from 'mdast';
import { hasCopyMarker } from '../../markdown/copyMarker';
import { richTextFromClipboard } from '../richTextPaste';

// The HTML below is made up. Its structure follows what Word, Outlook, Gmail, Google Docs, Slack,
// VS Code, JetBrains IDEs, Excel and Google Sheets put on the clipboard.

const browser = new Window({ url: 'http://localhost' });
let saved: PropertyDescriptor | undefined;
beforeAll(() => {
  saved = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { value: browser.DOMParser, configurable: true, writable: true });
});
afterAll(async () => {
  if (saved) Object.defineProperty(globalThis, 'DOMParser', saved);
  else Reflect.deleteProperty(globalThis, 'DOMParser');
  await browser.happyDOM.close();
});

const isReferenceLink = (url: string) => url.startsWith('https://oc.test/session/');

function convert(flavours: Record<string, string>): string | null {
  return richTextFromClipboard({
    types: Object.keys(flavours),
    getData: (type: string) => flavours[type] ?? '',
  }, { isReferenceLink });
}

const wordsOf = (html: string) => {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  body.querySelectorAll('style, script, button, [aria-hidden], [style*="display:none"], [style*="mso-list:Ignore"]').forEach((node) => node.remove());
  const texts: string[] = [];
  const collect = (node: Node) => node.childNodes.forEach((child) => (child.nodeType === 3 ? texts.push(child.textContent ?? '') : collect(child)));
  collect(body);
  return texts.join(' ').match(/[\p{L}\p{N}]+/gu) ?? [];
};

const html = (html: string, plain?: string) => convert({ 'text/plain': plain ?? wordsOf(html).join(' '), 'text/html': html });

type Fixture = { name: string; html: string; expected: string | null; plain?: string; dropped?: string[] };

const word = (strings: string[]) => strings.join('\n');

const DOCS_TEXT = 'font-family:Arial;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;';
const docsSpan = (text: string, extra = '') => `<span style="${DOCS_TEXT}${extra}">${text}</span>`;
const docsLi = (level: number, text: string, type = 'disc') => `<li dir="ltr" style="list-style-type:${type};font-family:Arial;font-weight:400;white-space:pre;" aria-level="${level}"><p dir="ltr" style="line-height:1.38;" role="presentation">${docsSpan(text)}</p></li>`;

const fixtures: Fixture[] = [
  {
    name: 'Word and Outlook desktop (layout table, o:p, split runs, mso-list levels with · and o, Excel namespace)',
    html: word([
      '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head>',
      '<meta name=ProgId content=Word.Document><meta name=Generator content="Microsoft Word 15"><style><!-- p.MsoNormal {margin:0in} --></style></head>',
      '<body lang=EN-US><div class=WordSection1><table class=MsoNormalTable border=0 cellspacing=0 cellpadding=0><tr><td>',
      '<p class=MsoNormal>Hello team,<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p>',
      '<p class=MsoNormal>Please <b><span style=\'mso-bidi-font-weight:normal\'>review</span></b><b><span style=\'mso-bidi-font-weight:normal\'> the </span></b><b>draft</b> and note the <i>tone</i>.<o:p></o:p></p>',
      '<p class=MsoListParagraph style=\'text-indent:-.25in;mso-list:l0 level1 lfo1\'><![if !supportLists]><span style=\'font-family:Symbol\'><span style=\'mso-list:Ignore\'>·<span style=\'font:7.0pt "Times New Roman"\'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>First point<o:p></o:p></p>',
      '<p class=MsoListParagraph style=\'margin-left:1.0in;text-indent:-.25in;mso-list:l0 level2 lfo1\'><![if !supportLists]><span style=\'font-family:"Courier New"\'><span style=\'mso-list:Ignore\'>o<span style=\'font:7.0pt "Times New Roman"\'>&nbsp;&nbsp; </span></span></span><![endif]>Sub point<o:p></o:p></p>',
      '<p class=MsoListParagraph style=\'text-indent:-.25in;mso-list:l1 level1 lfo2\'><![if !supportLists]><span style=\'mso-list:Ignore\'>1.<span style=\'font:7.0pt "Times New Roman"\'>&nbsp;&nbsp; </span></span><![endif]>Numbered one<o:p></o:p></p>',
      '<p class=MsoListParagraph style=\'text-indent:-.25in;mso-list:l2 level1 lfo3\'><span style=\'mso-list:Ignore\'>§<span style=\'font:7.0pt "Times New Roman"\'>&nbsp;&nbsp; </span></span>Square bullet<o:p></o:p></p>',
      '</td></tr></table></div></body></html>',
    ]),
    expected: [
      'Hello team,',
      '',
      'Please **review the draft** and note the *tone*.',
      '',
      '- First point',
      '  - Sub point',
      '',
      '1. Numbered one',
      '',
      '- Square bullet',
    ].join('\n'),
  },
  {
    name: 'Outlook on the web',
    html: word([
      '<div class="elementToProof" style="font-family: Calibri, Helvetica, sans-serif; font-size: 12pt; color: rgb(0, 0, 0);">',
      'Status: <b>green</b> and <i>stable</i>, see <a href="https://example.test/status?id=1">the board</a>.</div>',
      '<div class="elementToProof" style="font-family: Calibri, Helvetica, sans-serif;"><br></div>',
      '<ul style="margin: 0"><li>Alpha item</li><li>Beta <b>item</b></li></ul>',
    ]),
    expected: ['Status: **green** and *stable*, see [the board](https://example.test/status?id=1).', '', '- Alpha item', '- Beta **item**'].join('\n'),
  },
  {
    name: 'Gmail',
    html: word([
      '<div dir="ltr">Dear all,<div><br></div><div>The <b>quarterly</b> numbers: <a href="https://example.test/q3" target="_blank">https://example.test/q3</a></div>',
      '<div><br></div><div><i>Thanks</i>,</div><div>Sam Example</div></div>',
    ]),
    expected: ['Dear all,', '', 'The **quarterly** numbers: https://example.test/q3', '', '*Thanks*,', '', 'Sam Example'].join('\n'),
  },
  {
    name: 'Google Docs prose, heading and flat lists (spans carry white-space:pre-wrap)',
    html: word([
      '<meta charset=\'utf-8\'><b style="font-weight:normal;" id="docs-internal-guid-0000">',
      `<h1 dir="ltr" style="margin-top:20pt;">${docsSpan('Project Plan', 'font-size:20pt;font-weight:700;')}</h1>`,
      `<p dir="ltr">${docsSpan('Intro with ')}${docsSpan('bold', 'font-weight:700;')}${docsSpan(' italic ', 'font-style:italic;')}${docsSpan('and ')}`,
      `<a href="https://example.test/docs">${docsSpan('a link', 'color:#1155cc;text-decoration:underline;')}</a>${docsSpan('.')}</p>`,
      `<ul style="margin-top:0;">${docsLi(1, 'Top item')}</ul>`,
      `<ul style="margin-top:0;">${docsLi(2, 'Nested item', 'circle')}</ul>`,
      `<ol style="margin-top:0;">${docsLi(1, 'Step one', 'decimal')}</ol>`,
      `<ol start="2" style="margin-top:0;">${docsLi(1, 'Step two', 'decimal')}</ol>`,
      '</b>',
    ]),
    expected: [
      '# Project Plan',
      '',
      'Intro with **bold** *italic* and [a link](https://example.test/docs).',
      '',
      '- Top item',
      '  - Nested item',
      '1. Step one',
      '2. Step two',
    ].join('\n'),
  },
  {
    name: 'Google Docs nested lists as direct child lists, indented to the parent marker',
    html: word([
      '<meta charset=\'utf-8\'><b style="font-weight:normal;" id="docs-internal-guid-0001">',
      `<ol style="margin-top:0;">${docsLi(1, 'One', 'decimal')}`,
      `<ol>${docsLi(2, 'One A', 'lower-alpha')}<ul>${docsLi(3, 'Deep bullet')}</ul></ol>`,
      `${docsLi(1, 'Two', 'decimal')}</ol>`,
      '</b>',
    ]),
    expected: ['1. One', '   1. One A', '      - Deep bullet', '2. Two'].join('\n'),
  },
  {
    name: 'Google Docs empty list item: numbering is kept, a trailing empty item goes',
    html: word([
      '<meta charset=\'utf-8\'><b style="font-weight:normal;" id="docs-internal-guid-0002">',
      `<ol style="margin-top:0;">${docsLi(1, 'First', 'decimal')}<li dir="ltr" style="list-style-type:decimal;white-space:pre;" aria-level="1"><br /></li>${docsLi(1, 'Third', 'decimal')}`,
      '<li dir="ltr" style="list-style-type:decimal;white-space:pre;" aria-level="1"><br /></li></ol>',
      '</b>',
    ]),
    expected: ['1. First', '2.', '3. Third'].join('\n'),
  },
  {
    name: 'Google Docs plain paragraphs keep today\'s paste',
    html: `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-0003"><p dir="ltr">${docsSpan('Just text')}</p></b>`,
    expected: null,
  },
  {
    name: 'web article with a highlighted code block, a Copy button, a link with () in its URL and ] in its text',
    html: word([
      '<article><h2>Install</h2><p>Run the <code>setup</code> step first, then:</p><div class="highlight"><pre><code class="language-sh"><span class="nb">make</span> <span class="o">build</span>',
      '<span>echo</span> `ok`</code></pre><button class="copy">Copy</button></div>',
      '<p>Read <a href="https://example.test/guide(v2)">the guide [draft]</a> next.</p></article>',
    ]),
    expected: ['## Install', '', 'Run the `setup` step first, then:', '', '```', 'make build', 'echo `ok`', '```', '', 'Read [the guide \\[draft\\]](https://example.test/guide%28v2%29) next.'].join('\n'),
    dropped: ['guide', 'draft'],
  },
  {
    name: 'VS Code without vscode-editor-data (white-space: pre and monospace)',
    html: '<meta charset=\'utf-8\'><div style="color: #d4d4d4;background-color: #1e1e1e;font-family: Menlo, Monaco, \'Courier New\', monospace;font-weight: normal;font-size: 12px;white-space: pre;"><div><span style="color: #569cd6;">const</span><span style="color: #d4d4d4;"> total = </span><span style="color: #b5cea8;">1</span></div></div>',
    expected: null,
  },
  {
    name: 'JetBrains pre',
    html: '<html><head><meta http-equiv="content-type" content="text/html; charset=UTF-8"></head><body><pre style="background-color:#2b2b2b;color:#a9b7c6;font-family:\'JetBrains Mono\',monospace;"><span style="color:#cc7832;">fun </span>main() {}</pre></body></html>',
    expected: null,
  },
  {
    name: 'Ghostty-style monospace div (white-space and monospace)',
    html: '<div style="font-family:\'Example Mono\',monospace;white-space:pre-wrap;"><b>$ ls -la</b><br>total 4</div>',
    expected: null,
  },
  {
    name: 'mixed prose with a styled monospace pre block keeps it as a fenced code block',
    html: '<h2>Log</h2><p><b>Note</b> this.</p><div style="white-space: pre; font-family: monospace;">line 1\n  line 2</div>',
    expected: ['## Log', '', '**Note** this.', '', '```', 'line 1', '  line 2', '```'].join('\n'),
  },
  {
    name: 'monospace font alone is not code',
    html: '<div style="font-family:\'Example Mono\',monospace;"><b>Report</b><br>total 4</div>',
    expected: ['**Report**', 'total 4'].join('\n'),
  },
  {
    name: 'pre-wrap alone is not code',
    html: '<div style="font-family:Arial;white-space:pre-wrap;"><b>Report</b><br>total 4</div>',
    expected: ['**Report**', 'total 4'].join('\n'),
  },
  {
    name: 'monospace-font prose email keeps its formatting',
    html: '<p style="font-family: Consolas, \'Courier New\';">Meeting <b>notes</b> are <a href="https://example.test/notes">here</a>.</p>',
    expected: 'Meeting **notes** are [here](https://example.test/notes).',
  },
  {
    name: 'Excel (ProgId, table only)',
    html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=ProgId content=Excel.Sheet><meta name=Generator content="Microsoft Excel 15"></head><body><table><tr><td>Item</td><td><b>Qty</b></td></tr><tr><td>Pear</td><td>4</td></tr></table></body></html>',
    expected: null,
  },
  {
    name: 'Google Sheets (data-sheets attributes)',
    html: '<meta charset=\'utf-8\'><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}--></style><table data-sheets-root="1" border="1"><tr><td data-sheets-value="x"><b>Item</b></td><td>Qty</td></tr><tr><td>Plum</td><td>7</td></tr></table></google-sheets-html-origin>',
    expected: null,
  },
  {
    name: 'a sheet marker with text outside the table still converts',
    html: '<html><head><meta name=ProgId content=Excel.Sheet></head><body><p>Totals <b>below</b></p><table><tr><td>Pear</td><td>4</td></tr></table></body></html>',
    expected: ['Totals **below**', '', 'Pear\t4'].join('\n'),
  },
  {
    name: 'a table that is not a spreadsheet: one-line cells join with tabs',
    html: '<table><tr><th>Name</th><th>Qty</th></tr><tr><td>Apple</td><td><b>3</b></td></tr></table>',
    expected: 'Name\tQty\nApple\t**3**',
  },
  {
    name: 'plain web paragraph keeps today\'s paste',
    html: '<meta charset=\'utf-8\'><p style="color: rgb(0, 0, 0); font-weight: 400;">Just a plain sentence.</p>',
    expected: null,
  },
  {
    name: 'OpenChamber\'s own marked copy (inline wrapper)',
    html: '<span data-openchamber-copy=""><strong>chosen</strong> words</span>',
    expected: null,
  },
  {
    name: 'OpenChamber\'s own marked copy (block wrapper, between fragment comments)',
    html: '<!--StartFragment--><div data-openchamber-copy=""><h2>Plan</h2><p><em>first</em></p></div><!--EndFragment-->',
    expected: null,
  },
  {
    name: 'text that only mentions the marker attribute is converted',
    html: '<p>The data-openchamber-copy attribute marks <b>our</b> copies.</p>',
    expected: 'The data-openchamber-copy attribute marks **our** copies.',
  },
  {
    name: 'the marker in another attribute, a comment or a longer attribute name is not the marker',
    html: '<!-- <span data-openchamber-copy=""> --><p title="data-openchamber-copy">Some <b>words</b></p><span data-openchamber-copy-x="">more</span>',
    expected: 'Some **words**\n\nmore',
  },
  {
    name: 'links: unsafe schemes and relative links keep their text, mailto and https are kept, reference links stay bare',
    html: word([
      '<p><b>Links</b>: <a href="javascript:void(0)">script</a>, <a href="/relative">rel</a>, <a href="mailto:ann@example.test">write us</a>,',
      '<a href="https://oc.test/session/ses_abc">that session</a> and <a href="https://example.test/a b">spaced</a>.</p>',
    ]),
    expected: '**Links**: script, rel, [write us](mailto:ann@example.test), https://oc.test/session/ses_abc and spaced.',
    dropped: ['that', 'session'],
  },
  {
    name: 'an https link without a host or with an invalid address keeps its text only',
    html: '<p><b>Bad</b> <a href="https:">scheme only</a>, <a href="https://">no host</a>, <a href="http://[bad">broken</a>, <a href="https://example.test/ok">fine</a>.</p>',
    expected: '**Bad** scheme only, no host, broken, [fine](https://example.test/ok).',
  },
  {
    name: 'hidden content is skipped; bold and italic inside headings: italics stay, bold goes',
    html: '<h2><b>Big</b> <i>news</i></h2><p>Visible <span style="display:none">secret</span><span aria-hidden="true">ghost</span> <b>end</b></p>',
    expected: ['## Big *news*', '', 'Visible **end**'].join('\n'),
    dropped: ['secret', 'ghost'],
  },
  {
    name: 'code with backticks gets a longer fence and inline code a longer marker',
    html: '<p>Use <code>a `tick` b</code> here.</p><pre>line one\n```\nline two</pre>',
    expected: ['Use ``a `tick` b`` here.', '', '````', 'line one', '```', 'line two', '````'].join('\n'),
  },
  {
    name: 'inline code keeps its padding inside the delimiters',
    html: '<p>Keep <code> padded </code> and <code>`edge</code> as typed.</p>',
    expected: 'Keep `  padded  ` and `` `edge `` as typed.',
  },
  {
    name: 'nested lists and p inside li',
    html: '<ul><li><p>One</p><ul><li>One A</li><li>One <b>B</b></li></ul></li><li>Two</li></ul>',
    expected: ['- One', '  - One A', '  - One **B**', '- Two'].join('\n'),
  },
  {
    name: 'a layout table with block cells emits the blocks in order',
    html: '<table><tr><td><p>Left <b>side</b></p><p>more</p></td><td><p>Right side</p></td></tr></table>',
    expected: ['Left **side**', '', 'more', '', 'Right side'].join('\n'),
  },
  {
    name: 'overlapping marks keep an unchanged outer mark open',
    html: '<ul><li><i>M<b>ultip</b>le</i></li><li><b>one <i>two</i> three</b></li><li><b>a</b><b><i>b</i></b> c</li></ul>',
    expected: ['- *M**ultip**le*', '- **one *two* three**', '- **a*b*** c'].join('\n'),
    plain: 'Multiple\none two three\nab c',
  },
  {
    name: 'a mark stops before the space that ends it',
    html: '<p><b>bold </b>plain <i>it </i><b><i>both</i> only bold</b></p>',
    expected: '**bold** plain *it **both*** **only bold**',
    plain: 'bold plain it both only bold',
  },
  {
    name: 'Word lists: numbers per level, nesting under the parent marker, separate lists, restart',
    html: word([
      '<p class=MsoListParagraph style=\'mso-list:l0 level1 lfo1\'><span style=\'mso-list:Ignore\'>1.<span>&nbsp;</span></span>Aaa</p>',
      '<p class=MsoListParagraph style=\'mso-list:l0 level2 lfo1\'><span style=\'mso-list:Ignore\'>a.<span>&nbsp;</span></span>Bbb</p>',
      '<p class=MsoListParagraph style=\'mso-list:l0 level3 lfo1\'><span style=\'mso-list:Ignore\'>i.<span>&nbsp;</span></span>Ccc</p>',
      '<p class=MsoListParagraph style=\'mso-list:l0 level2 lfo1\'><span style=\'mso-list:Ignore\'>b.<span>&nbsp;</span></span>Ddd</p>',
      '<p class=MsoListParagraph style=\'mso-list:l0 level1 lfo1\'><span style=\'mso-list:Ignore\'>2.<span>&nbsp;</span></span>Eee</p>',
      '<p class=MsoListParagraph style=\'mso-list:l0 level2 lfo1\'><span style=\'mso-list:Ignore\'>·<span>&nbsp;</span></span>Fff</p>',
      '<p class=MsoListParagraph style=\'mso-list:l5 level1 lfo2\'><span style=\'mso-list:Ignore\'>1.<span>&nbsp;</span></span>Restart one</p>',
      '<p class=MsoListParagraph style=\'mso-list:l5 level1 lfo2\'><span style=\'mso-list:Ignore\'>2.<span>&nbsp;</span></span>Restart two</p>',
      '<p class=MsoListParagraph style=\'mso-list:l9 level1 lfo4\'><span style=\'mso-list:Ignore\'>·<span>&nbsp;</span></span>Other bullet</p>',
    ]),
    expected: [
      '1. Aaa',
      '   1. Bbb',
      '      1. Ccc',
      '   2. Ddd',
      '2. Eee',
      '   - Fff',
      '',
      '1) Restart one',
      '2) Restart two',
      '',
      '- Other bullet',
    ].join('\n'),
  },
  {
    name: 'Word list paragraphs of another list id at a deeper level stay nested',
    html: word([
      '<p style=\'mso-list:l1 level1 lfo1\'><span style=\'mso-list:Ignore\'>1.<span>&nbsp;</span></span>Lorem</p>',
      '<p style=\'mso-list:l0 level2 lfo2\'><span style=\'mso-list:Ignore\'>·<span>&nbsp;</span></span>Dolor</p>',
      '<p style=\'mso-list:l1 level1 lfo1\'><span style=\'mso-list:Ignore\'>2.<span>&nbsp;</span></span>Ipsum</p>',
    ]),
    expected: ['1. Lorem', '   - Dolor', '2. Ipsum'].join('\n'),
  },
  {
    name: 'a Word continuation paragraph stays a paragraph and the list goes on',
    html: word([
      '<p style=\'mso-list:l0 level1 lfo1\'><span style=\'mso-list:Ignore\'>1.<span>&nbsp;</span></span>First</p>',
      '<p class=MsoNormal>Explaining the first</p>',
      '<p style=\'mso-list:l0 level1 lfo1\'><span style=\'mso-list:Ignore\'>2.<span>&nbsp;</span></span>Second</p>',
    ]),
    expected: ['1. First', '', 'Explaining the first', '', '2. Second'].join('\n'),
  },
  {
    name: 'Word numbered headings keep their number label',
    html: word([
      '<h1 style=\'mso-list:l0 level1 lfo1\'><span style=\'mso-list:Ignore\'>1.<span>&nbsp;</span></span>Intro <b>part</b></h1>',
      '<h3 style=\'mso-list:l1 level1 lfo2\'><span style=\'font-family:Symbol;mso-list:Ignore\'>·<span>&nbsp;</span></span>Bulleted</h3>',
    ]),
    expected: ['# 1. Intro part', '', '### Bulleted'].join('\n'),
    plain: '1. Intro part\n· Bulleted',
  },
  {
    name: 'a share or session link under another label counts as formatting',
    html: '<p>See <a href="https://oc.test/session/ses_abc">that chat</a></p>',
    expected: 'See https://oc.test/session/ses_abc',
    dropped: ['that', 'chat'],
  },
];

describe('rich text paste converter', () => {
  for (const fixture of fixtures) {
    test(fixture.name, () => {
      const output = html(fixture.html, fixture.plain);
      expect(output).toBe(fixture.expected);
      if (output === null) return;
      for (const visible of wordsOf(fixture.html)) {
        if (fixture.dropped?.includes(visible)) continue;
        expect(output).toContain(visible);
      }
    });
  }

  test('a labelled reference link alone on an HTML-only clipboard is not lost', () => {
    expect(convert({ 'text/html': '<a href="https://oc.test/session/ses_abc">that chat</a>' })).toBe('https://oc.test/session/ses_abc');
  });

  test('VS Code with vscode-editor-data keeps today\'s paste whatever the HTML holds', () => {
    expect(convert({ 'text/plain': 'x', 'text/html': '<b>bold</b> text', 'vscode-editor-data': '{"mode":"typescript"}' })).toBeNull();
  });

  test('Slack: text/markdown wins over the lossy text/plain, reference links are unwrapped', () => {
    const markdown = [
      '**Release** notes: see [the runbook](https://example.test/runbook) and [session](https://oc.test/session/ses_abc).',
      'A ![picture](https://oc.test/session/ses_img) stays.',
    ].join('\n');
    expect(convert({ 'text/plain': 'Release notes: see the runbook and session.', 'text/markdown': markdown })).toBe([
      '**Release** notes: see [the runbook](https://example.test/runbook) and https://oc.test/session/ses_abc.',
      'A ![picture](https://oc.test/session/ses_img) stays.',
    ].join('\n'));
  });

  test('a text/markdown payload with a backtick or ~~~ anywhere keeps its links as they are', () => {
    for (const code of ['and `inline [x](https://oc.test/session/ses_in)` code', '```\n[x](https://oc.test/session/ses_f)\n```', '~~~\ncode\n~~~']) {
      const markdown = `[session](https://oc.test/session/ses_abc)\n${code}`;
      expect(convert({ 'text/plain': 'x', 'text/markdown': markdown })).toBe(markdown);
    }
  });

  test('an empty text/markdown falls through to the HTML', () => {
    expect(convert({ 'text/plain': 'bold', 'text/markdown': '  \n', 'text/html': '<b>bold</b>' })).toBe('**bold**');
  });

  test('the marker wins over a text/markdown flavour', () => {
    expect(convert({ 'text/plain': 'x', 'text/markdown': '**x**', 'text/html': '<span data-openchamber-copy=""><b>x</b></span>' })).toBeNull();
  });

  test('a text/plain-only clipboard stays untouched', () => {
    expect(convert({ 'text/plain': 'just text' })).toBeNull();
  });

  test('a paste whose plain text or converted text starts with ! stays the plain text', () => {
    expect(convert({ 'text/plain': ' !note bold', 'text/html': '<p> !note <b>bold</b></p>' })).toBeNull();
    expect(convert({ 'text/plain': '!echo hello world', 'text/html': '<p>!echo <b>hello</b> world</p>' })).toBeNull();
    expect(convert({ 'text/plain': '!echo hello world', 'text/html': '<p><b>!echo hello world</b></p>' })).toBeNull();
    expect(convert({ 'text/plain': 'x', 'text/markdown': '!shell' })).toBeNull();
    expect(convert({ 'text/plain': '!shell', 'text/markdown': '**shell**' })).toBeNull();
    expect(convert({ 'text/plain': 'echo hello world', 'text/html': '<p>echo <b>hello</b> world</p>' })).toBe('echo **hello** world');
  });

  test('a Safari-style Word copy that lost a word separator in the HTML stays plain, a word split by emphasis does not', () => {
    const safari = '<p class=MsoNormal><i style=\'mso-bidi-font-style:normal\'>Italic</i><span>text.</span> And <b>bold</b>and more</p>';
    expect(convert({ 'text/plain': 'Italic text. And bold and more', 'text/html': safari })).toBeNull();
    expect(convert({ 'text/plain': 'Multiple words', 'text/html': '<p>M<b>ultip</b>le words</p>' })).toBe('M**ultip**le words');
    expect(convert({ 'text/plain': 'Italic text. And bold and more' })).toBeNull();
  });

  test('a list marker the plain text carries does not count as a word difference, a real difference does', () => {
    const list = '<ul><li><b>one</b></li><li>two</li></ul>';
    expect(convert({ 'text/plain': '· one\n· two', 'text/html': list })).toBe('- **one**\n- two');
    expect(convert({ 'text/plain': 'o\tone\n§ two', 'text/html': list })).toBe('- **one**\n- two');
    expect(convert({ 'text/plain': '1. one\na) two', 'text/html': list })).toBe('- **one**\n- two');
    expect(convert({ 'text/plain': 'one\nthree', 'text/html': list })).toBeNull();
  });

  test('a clipboard without text/plain converts without the word check', () => {
    expect(convert({ 'text/html': '<p>Some <b>bold</b>' })).toBe('Some **bold**');
  });

  test('raw HTML over 10,000,000 characters is refused before it is scanned or parsed', () => {
    expect(convert({ 'text/html': `<span data-openchamber-copy="">x</span>${' '.repeat(10_000_001)}` })).toBeNull();
    expect(convert({ 'text/html': `<b>bold</b>${' '.repeat(10_000_001)}` })).toBeNull();
  });

  test('HTML over 2,000,000 characters is refused, but data: URLs in attributes do not count', () => {
    expect(convert({ 'text/html': `<b>bold</b><p>${'x'.repeat(2_000_001)}</p>` })).toBeNull();
    expect(convert({ 'text/html': `<b>bold</b><p>data:${'x'.repeat(2_000_001)}</p>` })).toBeNull();
    expect(convert({ 'text/html': `<p><b>bold</b></p><img src="data:image/png;base64,${'A'.repeat(3_000_000)}">` })).toBe('**bold**');
  });

  test('more than 50,000 elements is refused', () => {
    expect(convert({ 'text/html': '<b>a</b>'.repeat(50_001) })).toBeNull();
  });

  test('list depth is clamped: no line is indented past eight levels, in nested lists, aria-level and Word levels', () => {
    const nested = `${'<ul><li>level '.repeat(20)}end${'</li></ul>'.repeat(20)}`;
    const flat = '<ol><li aria-level="5000">deep <b>one</b></li></ol>';
    const word = '<p style=\'mso-list:l0 level99 lfo1\'><span style=\'mso-list:Ignore\'>1.</span>Deep <b>one</b></p>';
    for (const source of [nested.replace('end', '<b>end</b>'), flat, word]) {
      const output = convert({ 'text/html': source }) ?? '';
      expect(output).not.toBe('');
      expect(Math.max(...output.split('\n').map((line) => /^ */.exec(line)?.[0].length ?? 0))).toBeLessThanOrEqual(40);
    }
  });

  test('the output limit is checked on the delivered text, the work budget is separate', () => {
    expect(convert({ 'text/html': `<ul><li>${'x'.repeat(1_100_000)}</li></ul>` })).toHaveLength(1_100_002);
    expect(convert({ 'text/html': `<p><b>${'x'.repeat(1_100_000)}</b></p>` })).toHaveLength(1_100_004);
  });

  test('a result past the output limit is refused although the input is below the element and work caps', () => {
    const lines = (count: number) => `${'<ul><li>'.repeat(8)}${`<p>${'x'.repeat(30)}</p>`.repeat(count)}${'</li></ul>'.repeat(8)}`;
    const accepted = lines(42_000);
    const refused = lines(43_000);
    expect(new DOMParser().parseFromString(refused, 'text/html').body.getElementsByTagName('*').length).toBeLessThan(50_000);
    expect(refused.length).toBeLessThan(2_000_000);
    expect(convert({ 'text/html': accepted })).toHaveLength(1_973_999);
    expect(convert({ 'text/html': refused })).toBeNull();
  });

  test('a result with no formatting beyond paragraphs and line breaks is today\'s paste', () => {
    expect(convert({ 'text/html': '<p>One</p><p>Two<br>three</p>' })).toBeNull();
  });

  test('bold and italic markers keep spaces outside and merge split runs', () => {
    expect(convert({ 'text/html': '<p>a<b> bold </b><b>run</b> <i>it</i><i>alic</i>!</p>' })).toBe('a **bold run** *italic*!');
  });
});

describe('copy marker', () => {
  const parse = (source: string) => new DOMParser().parseFromString(source, 'text/html');

  test('matches the attribute of a wrapper element in the body only', () => {
    expect(hasCopyMarker(parse('<span data-openchamber-copy="">x</span>'))).toBe(true);
    expect(hasCopyMarker(parse('<!--StartFragment--><div class="a" data-openchamber-copy>x</div><!--EndFragment-->'))).toBe(true);
    expect(hasCopyMarker(parse('<p>the data-openchamber-copy attribute</p>'))).toBe(false);
    expect(hasCopyMarker(parse('<p>&lt;span data-openchamber-copy&gt;</p>'))).toBe(false);
    expect(hasCopyMarker(parse('<p title="data-openchamber-copy">x</p>'))).toBe(false);
    expect(hasCopyMarker(parse('<span data-openchamber-copy-x="">x</span>'))).toBe(false);
  });
});

const markdownTree = (markdown: string): Root => unified().use(remarkParse).parse(markdown);
const listsOf = (markdown: string) => markdownTree(markdown).children.flatMap((node): { ordered: boolean; start: number | null | undefined; items: number }[] => (
  node.type === 'list' ? [{ ordered: Boolean(node.ordered), start: node.start, items: node.children.length }] : []
));
const strongParagraphs = (markdown: string) => markdownTree(markdown).children.filter((node) => (
  node.type === 'paragraph' && node.children.length === 1 && node.children[0].type === 'strong'
)).length;

const wordItem = (idAndOverride: string, level: number, label: string, text: string) => {
  const [id, override] = idAndOverride.split(' ');
  return wordParagraph(`${id} level${level}${override ? ` ${override}` : ''}`, label, text);
};
const wordParagraph = (list: string, label: string, text: string) => (
  `<p class=MsoListParagraph style='mso-list:${list}'><span style='mso-list:Ignore'>${label}<span>&nbsp;</span></span>${text}</p>`
);

describe('rich text paste, review round 2', () => {
  test('false word fallbacks: table separators and genuine leading numbers convert', () => {
    const cases: [string, string, string][] = [
      ['<table><tr><th><b>Project</b></th><td>12 gates</td></tr></table>', 'Project\t12 gates', '**Project**\t12 gates'],
      ['<table><tr><td>Owner</td><td><i>Dr. Lane</i></td></tr></table>', 'Owner\tDr. Lane', 'Owner\t*Dr. Lane*'],
      ['<ul><li><b>2026</b> release</li></ul>', '2026 release', '- **2026** release'],
      ['<ul><li>12 green <b>apples</b></li></ul>', '12 green apples', '- 12 green **apples**'],
    ];
    for (const [source, plain, expected] of cases) expect(convert({ 'text/plain': plain, 'text/html': source })).toBe(expected);
  });

  test('a real difference of words, a joined word or a long plain text still gives the plain paste', () => {
    expect(convert({ 'text/plain': 'Italic text.', 'text/html': '<p><i>Italic</i>text.</p>' })).toBeNull();
    expect(convert({ 'text/plain': 'one two three', 'text/html': '<p><b>one</b> three</p>' })).toBeNull();
    expect(convert({ 'text/plain': 'word '.repeat(500_000), 'text/html': '<p><b>word</b></p>' })).toBeNull();
  });

  test('the depth fallback keeps every item', () => {
    const levels = ['Overview', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const source = `${levels.map((text) => `<ul><li>${text}`).join('')}<ul><li>First topic</li><li><b>Second topic</b></li></ul>${'</li></ul>'.repeat(levels.length)}`;
    const output = convert({ 'text/html': source }) ?? '';
    for (const text of [...levels, 'First topic', 'Second topic']) expect(output).toContain(text);
  });

  test('independent ordered lists parse as separate lists, with their own starts', () => {
    const combined = [wordItem('l1', 1, '1.', 'Item1'), wordItem('l1', 1, '2.', 'Item 2'), wordItem('l0 lfo2', 1, '1.', 'Item 1'), wordItem('l0 lfo2', 1, '2.', 'Item2')].join('\n');
    expect(listsOf(html(combined) ?? '')).toEqual([{ ordered: true, start: 1, items: 2 }, { ordered: true, start: 1, items: 2 }]);

    const different = [
      wordItem('l1 lfo1', 1, '1.', 'One'), wordItem('l1 lfo1', 1, '2.', 'Two'), '<p class=MsoNormal><b><o:p>&nbsp;</o:p></b></p>', wordItem('l2 lfo2', 1, 'A.', 'Foo'),
      wordItem('l1 lfo1', 1, '3.', 'Three'), wordItem('l1 lfo1', 1, '4.', 'Four'),
      wordItem('l0 lfo3', 2, 'a.', 'Sub-1'), wordItem('l0 lfo3', 2, 'b.', 'Sub-2'),
    ].join('\n');
    const output = html(different) ?? '';
    expect(listsOf(output)).toEqual([{ ordered: true, start: 1, items: 2 }, { ordered: true, start: 1, items: 1 }, { ordered: true, start: 3, items: 2 }]);
    const last = markdownTree(output).children.filter((node): node is List => node.type === 'list')[2];
    expect(last.children[1].children.flatMap((node) => (node.type === 'list' ? [node.children.length] : []))).toEqual([2]);
  });

  test('a source restart with the same ids starts a new list, and explicit ordinals are kept', () => {
    const restart = [wordItem('l0 lfo1', 1, '5.', 'Fifth'), wordItem('l0 lfo1', 1, '6.', 'Sixth'), wordItem('l0 lfo1', 1, '1.', 'First'), wordItem('l0 lfo1', 1, '2.', 'Second')].join('\n');
    expect(listsOf(html(restart) ?? '')).toEqual([{ ordered: true, start: 5, items: 2 }, { ordered: true, start: 1, items: 2 }]);
  });

  test('flat Docs levels count per level and a child never consumes the parent number', () => {
    const flat = '<ol><li aria-level="1">P1</li><li aria-level="2">Child</li><li aria-level="1">P2</li></ol>';
    const output = html(`<b style="font-weight:normal;" id="docs-internal-guid-9">${flat}</b>`) ?? '';
    expect(output).toBe(['1. P1', '   1. Child', '2. P2'].join('\n'));
    expect(listsOf(output)).toEqual([{ ordered: true, start: 1, items: 2 }]);
    expect(listsOf(html('<ol start="4"><li aria-level="1">a</li><li aria-level="1">b</li></ol>') ?? '')).toEqual([{ ordered: true, start: 4, items: 2 }]);
  });

  test('separate ol elements are separate lists, a continuing start is not', () => {
    expect(listsOf(html('<ol><li><b>a</b></li></ol><ol><li>b</li></ol>') ?? '')).toEqual([{ ordered: true, start: 1, items: 1 }, { ordered: true, start: 1, items: 1 }]);
    expect(listsOf(html('<ol><li><b>a</b></li></ol><ol start="2"><li>b</li></ol>') ?? '')).toEqual([{ ordered: true, start: 1, items: 2 }]);
  });

  test('marks close at a blank line and open again after it', () => {
    const output = html('<p><b>first<br><br>second</b></p>', 'first\n\nsecond') ?? '';
    expect(output).toBe('**first**\n\n**second**');
    expect(strongParagraphs(output)).toBe(2);
    expect(html('<p><b>one<br>two</b></p>', 'one\ntwo')).toBe('**one\ntwo**');
  });

  test('usable text/markdown is not vetoed by HTML that is too big to inspect', () => {
    const markdown = '**x** [s](https://oc.test/session/ses_a)';
    expect(convert({ 'text/plain': 'x s', 'text/markdown': markdown, 'text/html': ' '.repeat(10_000_001) })).toBe('**x** https://oc.test/session/ses_a');
    expect(convert({ 'text/plain': 'x', 'text/markdown': markdown, 'text/html': '<span data-openchamber-copy="">x</span>' })).toBeNull();
    expect(convert({ 'text/plain': 'x', 'text/markdown': markdown, 'vscode-editor-data': '{}' })).toBeNull();
  });

  test('code keeps its whitespace: trailing spaces before a break, padding, and all-space code', () => {
    expect(html('<p>See <code>a  <br>b</code> done</p>')).toBe('See `a  \nb` done');
    expect(html('<p>Keep <code> </code>this <b>bold</b></p>')).toBe('Keep  this **bold**');
    expect(html('<p><b>Run</b> <code>x </code></p>')).toBe('**Run** ` x  `');
  });
});

describe('rich text paste, review round 3', () => {
  test('a bare prose word the HTML lacks gives the plain paste', () => {
    expect(convert({ 'text/plain': 'I agree', 'text/html': '<p><b>agree</b></p>' })).toBeNull();
    expect(convert({ 'text/plain': 'Mix concrete', 'text/html': '<p><b>concrete</b></p>' })).toBeNull();
    expect(convert({ 'text/plain': 'a b', 'text/html': '<ul><li><b>b</b></li></ul>' })).toBeNull();
    expect(convert({ 'text/plain': '1.one', 'text/html': '<ul><li><b>one</b></li></ul>' })).toBeNull();
  });

  test('only real list-marker syntax at the start of a plain line is skipped', () => {
    const list = '<ul><li><b>one</b></li><li>two</li></ul>';
    const expected = '- **one**\n- two';
    for (const plain of ['• one\n▪ two', '◦ one\n* two', '- one\n– two', '1. one\n  iv) two', 'a. one\nB) two', 'o\tone\no  two', '\t§\tone\n·\ttwo']) {
      expect(convert({ 'text/plain': plain, 'text/html': list })).toBe(expected);
    }
    expect(convert({ 'text/plain': 'o one\n· two', 'text/html': list })).toBeNull();
    expect(convert({ 'text/plain': 'one\n1.two', 'text/html': list })).toBeNull();
  });

  test('an ordinal is matched as the marker before it is matched as content', () => {
    const docs = '<ol><li><b>1</b></li><li>2</li></ol>';
    expect(convert({ 'text/plain': '1.\t1\n2.\t2', 'text/html': docs })).toBe('1. **1**\n2. 2');
    expect(convert({ 'text/plain': '1\n2', 'text/html': docs })).toBe('1. **1**\n2. 2');
  });

  test('a separate ordered list keeps its own start unless it continues the previous one', () => {
    const first = '<ol><li><b>a</b></li><li>b</li></ol>';
    expect(listsOf(html(`${first}<ol start="5"><li>c</li><li>d</li></ol>`) ?? '')).toEqual([{ ordered: true, start: 1, items: 2 }, { ordered: true, start: 5, items: 2 }]);
    expect(listsOf(html(`${first}<ol start="2"><li>c</li></ol>`) ?? '')).toEqual([{ ordered: true, start: 1, items: 2 }, { ordered: true, start: 2, items: 1 }]);
    expect(listsOf(html(`${first}<ol start="3"><li>c</li></ol>`) ?? '')).toEqual([{ ordered: true, start: 1, items: 3 }]);
  });

  test('breaks joined only by whitespace pieces are a blank line for marks', () => {
    const output = html('<p><b>first<br><code> </code><br>second</b></p>') ?? '';
    expect(strongParagraphs(output)).toBe(2);
    expect(html('<p><b>one<br><code> </code>two</b></p>')).toBe('**one\n two**');
  });

  test('HTML that cannot be parsed does not discard usable text/markdown', () => {
    const working = browser.DOMParser;
    const broken = class { parseFromString(): never { throw new Error('parser fault'); } };
    Object.defineProperty(globalThis, 'DOMParser', { value: broken, configurable: true, writable: true });
    try {
      expect(convert({ 'text/plain': 'x', 'text/markdown': '**x**', 'text/html': '<b>x</b>' })).toBe('**x**');
      expect(convert({ 'text/plain': 'x', 'text/html': '<b>x</b>' })).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'DOMParser', { value: working, configurable: true, writable: true });
    }
  });
});

describe('rich text paste, review round 4', () => {
  test('a plain-text marker is skipped only where the HTML has a list item', () => {
    expect(convert({ 'text/plain': 'J. Lane agreed.', 'text/html': '<p><b>Lane</b> agreed.</p>' })).toBeNull();
    expect(convert({ 'text/plain': 'Intro\n1.\nmore', 'text/html': '<p><b>Intro</b></p><p>more</p>' })).toBeNull();
    expect(convert({ 'text/plain': '1. Intro', 'text/html': '<p><b>Intro</b></p>' })).toBeNull();
    expect(convert({ 'text/plain': 'J. Lane agreed.', 'text/html': '<p><b>J. Lane</b> agreed.</p>' })).toBe('**J. Lane** agreed.');
    expect(convert({ 'text/plain': 'a) Lane', 'text/html': '<ul><li><b>Lane</b></li></ul>' })).toBe('- **Lane**');
  });

  test('the duplicate-token lookahead stays on one plain line', () => {
    expect(convert({ 'text/plain': 'A.\nA report', 'text/html': '<p><b>A.</b></p><p>A report</p>' })).toBe('**A.**\n\nA report');
  });

  test('empty numbered items skip their marker only inside a list', () => {
    const plain = (text: string) => ({ 'text/plain': text });
    expect(convert({ ...plain('1. one\n2.\n3. three'), 'text/html': '<ol><li><b>one</b></li><li></li><li>three</li></ol>' })).toBe('1. **one**\n2.\n3. three');
    expect(convert({ ...plain('1. one\n2.'), 'text/html': '<ol><li><b>one</b></li><li></li></ol>' })).toBe('1. **one**');
    expect(convert({ ...plain('1. one\n2.\nafter'), 'text/html': '<ol><li><b>one</b></li><li></li></ol><p>after</p>' })).toBe('1. **one**\n\nafter');
    expect(convert({ ...plain('one\n2.'), 'text/html': '<p><b>one</b></p>' })).toBeNull();
  });

  test('a list continues by the last ordinal emitted, not by trimmed empty items', () => {
    const first = '<ol><li><b>First item</b></li><li></li></ol>';
    const output = html(`${first}<ol start="3"><li>Third item</li></ol>`) ?? '';
    expect(listsOf(output)).toEqual([{ ordered: true, start: 1, items: 1 }, { ordered: true, start: 3, items: 1 }]);
    expect(listsOf(html(`${first}<ol start="2"><li>Second item</li></ol>`) ?? '')).toEqual([{ ordered: true, start: 1, items: 2 }]);
  });

  test('a code-styled inline span beside prose keeps its raw whitespace as inline code', () => {
    expect(html('<p>Run <span style="white-space:pre;font-family:monospace">a  b</span> and <b>stop</b></p>')).toBe('Run `a  b` and **stop**');
  });

  test('link labels keep Markdown punctuation literal and destinations encode it', () => {
    expect(html('<p>Open <a href="https://example.test">C:\\</a></p>')).toBe('Open [C:\\\\](https://example.test)');
    expect(html('<p>Open <a href="https://example.test">a`b * c]</a></p>')).toBe('Open [a\\`b \\* c\\]](https://example.test)');
    expect(html('<p>Open <a href="https://example.test/a\\b<c>">x</a></p>')).toBe('Open [x](https://example.test/a%5Cb%3Cc%3E)');
  });
});
