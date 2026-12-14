import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import * as highlights from '../../../ui/node_modules/@pierre/highlights/dist/default.js';
import languages from '../../../ui/node_modules/@pierre/highlights/dist/languages.js';
import { prepareTheme } from '../../../ui/node_modules/@pierre/highlights/dist/theme.js';
import tokenTypes from '../../../ui/node_modules/@pierre/highlights/dist/token-types.js';
import { highlightsLanguage } from '../../../ui/src/components/chat/markdown/highlightsEngine';
import { MARKDOWN_HIGHLIGHTS_THEME } from '../../../ui/src/lib/shiki/zedThemeFromAppTheme';

const home = homedir();
const outFlag = process.argv.indexOf('--out');
const out = outFlag > 0 ? resolve(process.argv[outFlag + 1]) : join(home, '.openchamber-nsh/evidence/highlighter/compare');
mkdirSync(out, { recursive: true });
const repo = resolve(import.meta.dir, '../../../..');
const PROTOTYPE_BASE = '7ae64dd93b';

type Input = { name: string; kind: 'fence' | 'language'; lang: string; code: string; count: number };
const inputs: Input[] = [];

const session = JSON.parse(readFileSync(join(home, '.openchamber-nsh/fixtures/transcript/session.json'), 'utf8'));
const blocks = new Map<string, Input>();
for (const message of session.messages) {
  for (const part of message.parts) {
    if (part.type !== 'text') continue;
    const fence = /^(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n\1[ \t]*$/gm;
    for (let m; (m = fence.exec(part.text)); ) {
      const info = m[2].trim();
      const key = `${info}\u0000${m[3]}`;
      const entry = blocks.get(key) ?? { name: `block ${blocks.size}`, kind: 'fence', lang: info, code: m[3], count: 0 };
      entry.count++;
      blocks.set(key, entry);
    }
  }
}
inputs.push(...blocks.values());

const manifest: Record<string, { file: string; lines: number }[]> = JSON.parse(
  readFileSync(join(home, '.openchamber-nsh/evidence/highlighter/results/manifest.json'), 'utf8'),
);
const PROTO_TREE = '~/.openchamber-nsh/worktrees/highlighter-proto/';
const read = (file: string): string => {
  if (file.startsWith(PROTO_TREE)) {
    return execFileSync('git', ['-C', repo, 'show', `${PROTOTYPE_BASE}:${file.slice(PROTO_TREE.length)}`], { encoding: 'utf8', maxBuffer: 64 << 20 });
  }
  return readFileSync(file.replace(/^~/, home), 'utf8');
};
for (const [lang, files] of Object.entries(manifest)) {
  const lines: string[] = [];
  for (const { file, lines: take } of files) lines.push(...read(file).replace(/\n$/, '').split('\n').slice(0, take));
  if (lines.length !== 5000) throw new Error(`${lang}: ${lines.length} lines, not 5000`);
  inputs.push({ name: `${lang} 5k`, kind: 'language', lang, code: lines.join('\n') + '\n', count: 1 });
}

const prepared = prepareTheme(MARKDOWN_HIGHLIGHTS_THEME);
const typed = highlights.createHighlighter();
const names = tokenTypes;
const ids = new Map<string, number>(Object.entries(languages));
const langId = (name: string) => {
  const id = ids.get(name);
  if (id === undefined) throw new Error(`${name}: no language id`);
  return id;
};

function react(input: Input): [number, number, string][] {
  const lang = input.kind === 'fence' ? (input.lang.split(/\s/)[0] ?? '').toLowerCase() || 'text' : input.lang;
  // SAFETY: highlightsLanguage reads only isSupportedLanguage, which this build of the package exports as packages/ui's import of it does.
  const resolved = highlightsLanguage(highlights as never, lang);
  const tokens = highlights.codeToTokens(input.code, { lang: resolved, theme: MARKDOWN_HIGHLIGHTS_THEME }).tokens;
  const records = typed.tokenizeLineRecords(langId(String(resolved).toLowerCase()), typed.writeInput(input.code));
  const spans: [number, number, string][] = [];
  let start = 0;
  for (let i = 0; i < records.length; i += 2) {
    if (records[i + 1] === 0xffffffff) { start = records[i]; continue; }
    if (records[i] > start) spans.push([start, records[i], names[records[i + 1]]]);
    start = records[i];
  }
  let k = 0;
  for (const line of tokens) for (const token of line) {
    const span = spans[k++];
    const color = prepared.styles[names.indexOf(span?.[2] ?? 'none')]?.color ?? prepared.fg;
    if (!span || span[0] !== token.offset || span[1] !== token.offset + token.content.length || color !== token.color) {
      throw new Error(`${input.name}: token ${k} is not its record: ${JSON.stringify(token)} vs ${JSON.stringify(span)}`);
    }
  }
  if (k !== spans.length) throw new Error(`${input.name}: ${spans.length - k} records without a token`);
  return spans;
}

const reference = inputs.map((input) => ({ name: input.name, spans: react(input) }));
writeFileSync(join(out, 'inputs.json'), JSON.stringify(inputs));
writeFileSync(join(out, 'react.json'), JSON.stringify(reference));
console.log(`${inputs.length} inputs (${blocks.size} distinct blocks, ${inputs.length - blocks.size} files), ${reference.reduce((n, r) => n + r.spans.length, 0)} React spans -> ${out}`);
