// Run with Bun and a checkout of https://github.com/pierrecomputer/pierre/pull/1450
// at 98d2d3db2ea90a7ad6f9ddd44921fcdcab2a528a with binaryen@132.0.0 and wabt@1.0.39.
// Remove this generated lexer when @pierre/highlights ships Blood.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const checkout = process.argv[2];
if (!checkout) throw new Error('Usage: bun scripts/generate-blood-highlights.mjs <pierre-checkout>');
const packages = resolve(checkout, 'packages');
const { buildHighlightsLexer } = await import(pathToFileURL(resolve(packages, 'wat-tools/highlights.ts')).href);
const source = readFileSync(resolve(packages, 'highlights/src/langs/blood.wat'), 'utf8');
// Use the standalone emitter. Keep $hlBlood as the checkpoint boundary for live edits.
const wat = source.replace('(import "../emitter.wat")', '(func $highlight (call $hlBlood))');
const language = buildHighlightsLexer({ name: 'blood', wat });
writeFileSync(new URL('../packages/ui/src/lib/shiki/blood/highlights.json', import.meta.url), `${JSON.stringify(language)}\n`);
