// report.mjs WORK           counts tests and paths, writes WORK/results/report.json
// report.mjs WORK --files   test files where our package differs from the baseline
// report.mjs WORK NAME TEXT failure messages of run NAME in test files whose path contains TEXT
import fs from 'node:fs';
import path from 'node:path';

const [workArg, mode, filter = ''] = process.argv.slice(2);
const work = path.resolve(workArg), results = path.join(work, 'results');
function load(name) {
  const file = path.join(results, `${name}.json`), tests = new Map();
  if (!fs.existsSync(file)) return tests;
  for (const suite of JSON.parse(fs.readFileSync(file, 'utf8')).testResults) {
    const at = suite.name.split('/packages/web/build/')[1], seen = {};
    for (const test of suite.assertionResults) {
      const title = `${at} > ${test.fullName}`;
      seen[title] = (seen[title] ?? 0) + 1;
      tests.set(`${title}#${seen[title]}`, { file: at, passed: test.status === 'passed', failed: test.status === 'failed', message: test.failureMessages?.[0] ?? '' });
    }
  }
  return tests;
}

if (mode && mode !== '--files') {
  for (const suite of JSON.parse(fs.readFileSync(path.join(results, `${mode}.json`), 'utf8')).testResults) {
    if (!suite.assertionResults.length && suite.name.includes(filter)) console.log(`## ${suite.name.split('/build/')[1]} did not load\n${suite.message.slice(0, 700)}\n`);
  }
  for (const [title, test] of load(mode)) if (test.failed && test.file.includes(filter)) console.log(`## ${title}\n${test.message.slice(0, 700)}\n`);
  process.exit();
}
const base = load('base'), ours = load('ours');
const differs = [...base].filter(([title, test]) => test.passed && !ours.get(title)?.passed);
if (mode === '--files') {
  console.log([...new Set(differs.map(([, test]) => test.file))].filter(file => fs.existsSync(path.join(work, 'main/packages/web', file))).join('\n'));
  process.exit();
}

const paths = fs.readFileSync(path.join(work, 'tree/packages/server-blood/distribution/npm/server-cc3aa12a9.txt'), 'utf8').trim().split('\n');
const known = new Set(paths);
const imports = new Map();
function importsOf(file) {
  if (!imports.has(file)) {
    const text = fs.readFileSync(path.join(work, 'run/base/packages/web/build', file), 'utf8');
    imports.set(file, [...text.matchAll(/(?:from\s*|import\(\s*|import\s+)['"](\.[^'"]+)['"]/g)]
      .map(match => path.posix.join(path.posix.dirname(file.replace(/^server\//, '')), match[1])).filter(name => known.has(name)));
  }
  return imports.get(file);
}
// The module a test file is about: the longest path its name starts with, otherwise its first import.
function subject(file) {
  let name = file.replace(/^server\//, '').replace(/\.test\.\w+$/, '');
  while (name.includes('/')) {
    if (known.has(`${name}.js`)) return `${name}.js`;
    const cut = name.search(/[-.][^-./]*$/);
    name = cut > name.lastIndexOf('/') ? name.slice(0, cut) : name.slice(0, name.lastIndexOf('/'));
  }
  return importsOf(file)[0] ?? file;
}
const main = load('main'), oursMain = load('ours-main');
const group = { 'as main': {}, own: {} };
for (const [title, test] of differs) {
  const there = oursMain.get(title), upstream = main.get(title);
  // Gone or changed in main, passing with its version of the test, or failing on main itself.
  const follows = oursMain.size > 0 && [...oursMain.values()].some(t => t.file === test.file) && (!there || there.passed || upstream?.failed);
  (group[follows ? 'as main' : 'own'][subject(test.file)] ??= []).push(title);
}
const tested = new Set([...base.values()].filter(test => test.passed).flatMap(test => importsOf(test.file)));
const kind = name => group.own[name] ? 'own difference' : group['as main'][name] ? 'as main' : tested.has(name) ? 'same' : 'not tested directly';
const count = {};
for (const name of paths) count[kind(name)] = (count[kind(name)] ?? 0) + 1;
const missing = fs.readFileSync(path.join(work, 'missing.txt'), 'utf8').trim().split('\n').filter(Boolean);
const total = list => Object.values(list).reduce((sum, titles) => sum + titles.length, 0);
console.log(`missing paths, names and resources: ${missing.length}`);
console.log(`baseline tests that pass on 2.12.1: ${[...base.values()].filter(t => t.passed).length}, on our package ${differs.length} of them fail: ${total(group['as main'])} as main, ${total(group.own)} own`);
console.log(`JS paths (${paths.length}):`, JSON.stringify(count));
for (const [name, titles] of Object.entries(group.own)) console.log(`  own ${titles.length}  ${name}`);
fs.writeFileSync(path.join(results, 'report.json'), JSON.stringify({ missing, count, ...group }, null, 1));
