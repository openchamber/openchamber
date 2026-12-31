// Which branches of the old handlers did the requests reach?  Run with Node:
//   node cover.mjs <coverage.json ...> -- <source file ...>      prints JSON per source
// Coverage counts blocks of the built bundles, source maps lead back to the lines.
import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { fileURLToPath } from 'node:url';

const split = process.argv.indexOf('--');
const inputs = process.argv.slice(2, split);
const wanted = process.argv.slice(split + 1);
const lines = new Map(wanted.map((name) => [name, new Map()]));
// Source maps name files from inside packages/web.
const tail = (name) => name.replace('packages/web/', '');
const scripts = new Map();
for (const input of inputs) for (const script of JSON.parse(readFileSync(input, 'utf8'))) (scripts.get(script.url) ?? scripts.set(script.url, []).get(script.url)).push(script.functions);
for (const [url, runs] of scripts) {
  const file = fileURLToPath(url);
  let map;
  try { map = new SourceMap(JSON.parse(readFileSync(`${file}.map`, 'utf8'))); } catch { continue; }
  if (!map.payload.sources.some((source) => wanted.some((name) => source.endsWith(tail(name))))) continue;
  const text = readFileSync(file, 'utf8');
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  // One count per byte: inner ranges come later and win. Two processes add up.
  const total = new Uint32Array(text.length);
  for (const functions of runs) {
    const counts = new Uint32Array(text.length);
    for (const { ranges } of functions) for (const { startOffset, endOffset, count } of ranges) counts.fill(count, startOffset, endOffset);
    for (let i = 0; i < counts.length; i += 1) total[i] += counts[i];
  }
  // Every mapped token gives its source position the count it has in the bundle.
  for (const [line, start] of starts.entries()) {
    const end = starts[line + 1] ?? text.length;
    let last;
    for (let at = start; at < end; at += 1) {
      const entry = map.findEntry(line, at - start);
      if (!entry.originalSource || entry === last || entry.generatedLine !== line || entry.generatedColumn !== at - start) continue;
      last = entry;
      const name = wanted.find((item) => entry.originalSource.endsWith(tail(item)));
      if (!name) continue;
      const row = lines.get(name);
      const place = `${entry.originalLine + 1}:${entry.originalColumn}`;
      row.set(place, Math.max(row.get(place) ?? 0, total[at]));
    }
  }
}
const out = {};
for (const [name, places] of lines) {
  const byLine = new Map();
  for (const [place, count] of places) {
    const line = Number(place.split(':')[0]);
    const row = byLine.get(line) ?? { hit: 0, missed: 0 };
    if (count > 0) row.hit += 1; else row.missed += 1;
    byLine.set(line, row);
  }
  // A line with both kinds holds a branch nobody took, a line with none was never reached.
  const missed = [...byLine].filter(([, row]) => row.missed > 0).map(([line, row]) => ({ line, whole: row.hit === 0 })).sort((a, b) => a.line - b.line);
  out[name] = { places: places.size, hit: [...places.values()].filter(Boolean).length, missed };
}
console.log(JSON.stringify(out));
