import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import * as highlights from '../../../ui/node_modules/@pierre/highlights/dist/default.js';
import type { Theme } from '../../../ui/node_modules/@pierre/highlights/dist/default.js';

const theme: Theme = { name: 'live-vs-full', appearance: 'dark', style: {}, cssVariables: true };
const dir = resolve(process.argv[2] ?? join(homedir(), '.openchamber-nsh/evidence/highlighter/compare'));

type Token = { offset: number; content: string; color?: string };
const lineKey = (lines: Token[][]) =>
  lines.map((line) => {
    const base = line[0]?.offset ?? 0;
    return line.filter((t) => t.content.length).map((t) => `${t.offset - base}:${t.content.length}:${t.color}`).join(' ');
  });
const full = (lang: string, code: string) => lineKey(highlights.codeToTokens(code, { lang, theme }).tokens);
const liveLines = (live: { lineCount: number; getLineTokens(i: number): { tokens: Token[] } }) =>
  lineKey(Array.from({ length: live.lineCount }, (_, i) => live.getLineTokens(i).tokens));
const firstDiff = (a: string[], b: string[]) => a.findIndex((x, i) => x !== b[i]);

const crafted: [string, string][] = [
  ['typescript', 'const a = foo\n(1)\n'],
  ['typescript', 'const a = foo\n\n\n(1)\nconst b = bar\n  (2, 3)\n'],
  ['typescript', 'const s = `a ${b\n} c`;\n/* x\n y */ let z = "é😀ü";\r\nfunction f(a: number) {\n  return a * 2 // done\n}\n'],
  ['rust', 'let x = compute\n(1);\nfn main() {\n    let y = x\n        .map(|v| v);\n}\n'],
  ['python', 'value = run\n(1)\ndef f(x):\n    """doc\n    string"""\n    return x\n'],
];

let differing = 0;
for (const [lang, code] of crafted) {
  for (const step of [1, 7, 31]) {
    const live = new highlights.LiveTokenizer({ lang, theme, code: '' });
    let at = 0;
    let found = 0;
    while (at < code.length) {
      let next = Math.min(code.length, at + step);
      if (next < code.length && code.charCodeAt(next - 1) >= 0xd800 && code.charCodeAt(next - 1) < 0xdc00) next++;
      const last = live.lineCount - 1;
      const column = live.getLineLength(last);
      live.applyEdits([{ range: { start: { line: last, character: column }, end: { line: last, character: column } }, newText: code.slice(at, next) }]);
      at = next;
      const a = full(lang, code.slice(0, at));
      const b = liveLines(live);
      const line = firstDiff(a, b);
      if (line >= 0) {
        found++;
        if (found <= 2) console.log(`${lang} step ${step} at ${at}: line ${line}\n  whole ${a[line]}\n  live  ${b[line]}`);
      }
    }
    live.dispose();
    differing += found;
    console.log(`${lang} ${JSON.stringify(code.slice(0, 24))}… step ${step}: ${found} differing prefixes`);
  }
}

if (existsSync(join(dir, 'inputs.json'))) {
  const inputs: { name: string; kind: string; lang: string; code: string }[] = JSON.parse(readFileSync(join(dir, 'inputs.json'), 'utf8'));
  for (const input of inputs) {
    const lang = input.kind === 'fence' ? (input.lang.split(/\s/)[0] || 'text').toLowerCase() : input.lang;
    if (!highlights.isSupportedLanguage(lang)) continue;
    const live = new highlights.LiveTokenizer({ lang, theme, code: input.code });
    const a = full(lang, input.code);
    const b = liveLines(live);
    live.dispose();
    const lines = a.filter((x, i) => x !== b[i]).length;
    console.log(`${input.name.padEnd(16)} fresh live document: ${lines} of ${a.length} lines differ`);
  }
}
console.log(`crafted: ${differing} differing prefixes`);
