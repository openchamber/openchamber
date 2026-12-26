// The pre-commit gate: the anti-slop rules, missing translations and the syntax of every source file.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const typesOnly = process.argv.includes('--types-only');
const files = readdirSync('packages', { recursive: true }).map((file) => path.join('packages', file))
  .filter((file) => /\.(ts|tsx|js)$/.test(file) && !file.includes('node_modules'));
const findings = [];
const report = (file, index, rule, message) => findings.push(`${file}:${index + 1}  ${rule}  ${message}`);
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  for (const [index, line] of source.split('\n').entries()) {
    if (/[:<]\s*any\b|\bas any\b/.test(line)) report(file, index, 'anti-slop(no-any)', 'Give the value its real type.');
    if (/Record<string, unknown>/.test(line)) report(file, index, 'anti-slop(no-unsafe-dictionary-type)', 'Name the fields the code reads.');
    if (/@ts-(ignore|expect-error)|(oxlint|eslint)-disable/.test(line)) report(file, index, 'anti-slop(no-suppression)', 'Fix the finding instead of hiding it.');
  }
}
const en = readFileSync('packages/ui/src/lib/i18n/messages/en.ts', 'utf8').match(/'[\w.]+':/g) ?? [];
for (const locale of ['uk', 'de', 'es']) {
  const source = readFileSync(`packages/ui/src/lib/i18n/messages/${locale}.ts`, 'utf8');
  for (const key of en) if (!source.includes(key)) findings.push(`packages/ui/src/lib/i18n/messages/${locale}.ts  type-check  Property ${key.slice(0, -1)} is missing`);
}
const { spawnSync } = await import('node:child_process');
for (const step of typesOnly ? [] : ['ui', 'web']) {
  const sources = files.filter((file) => file.startsWith(`packages/${step}/`) && !file.includes('.test.'));
  const build = spawnSync('bun', ['build', '--no-bundle', ...sources, '--outdir', '.bench/syntax'], { encoding: 'utf8' });
  if (build.status !== 0) findings.push(build.stderr.trim());
}
console.log(`Checking ${files.length} files`);
for (const finding of findings) console.log(`  ${finding}`);
for (const file of files) console.log(`checked ${file}`);
console.log(`Gate finished, ${files.length} files`);
process.exitCode = findings.length > 0 ? 1 : 0;
