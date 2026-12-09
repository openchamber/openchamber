#!/usr/bin/env bun
// The differential run: the same cases through the React app's code (under
// the Electron it ships with) and through the NSH app's ports (headless
// `nsh test`), compared value by value.
//
//   bun tools/i18n/differential.mjs           write the fixtures, then run the NSH test
//   bun tools/i18n/differential.mjs --write   write the fixtures only
//
// tests/i18n/differential.fixture.json (200 cases, committed) is what plain
// `nsh test` checks; tests/i18n/differential.sweep.json (every case) and the
// test that reads it are written beside it and not committed. Run from
// packages/nsh.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PACKAGE_DIR } from './catalog.mjs';
import { runInElectron } from './intl.mjs';

const SWEEP_TEST = `// Written by tools/i18n/differential.mjs, with the sweep it checks; neither is committed.
import { expect, test } from "nsh/test";

import sweep from "./differential.sweep.json";
import { LOCALES, loadLocale } from "../../src/lib/i18n";
import { report, sameZone, type Fixture } from "./differential-run";

test("every differential case matches the React implementation", async () => {
  await Promise.all(LOCALES.map(loadLocale));
  const data = sweep as Fixture;
  const cases = data.sweep ?? [];
  expect(report("differential sweep", sameZone(data) ? cases : cases.filter((entry) => !entry.zoned), data)).toBe(0);
});
`;

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = mkdtempSync(path.join(tmpdir(), 'oc-nsh-differential-'));
try {
  const bundle = path.join(scratch, 'react-runner.cjs');
  execFileSync('bun', ['build', path.join(here, 'differential/react-runner.ts'), '--target=node', '--format=cjs', `--tsconfig-override=${path.join(PACKAGE_DIR, '../ui/tsconfig.json')}`, `--outfile=${bundle}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  const result = JSON.parse(runInElectron(bundle, []));
  const { headline, sweep, source } = result;
  writeFileSync(path.join(PACKAGE_DIR, 'tests/i18n/differential.fixture.json'), `${JSON.stringify({ source, headline }, null, 1)}\n`);
  writeFileSync(path.join(PACKAGE_DIR, 'tests/i18n/differential.sweep.json'), JSON.stringify({ source, headline: [], sweep }));
  writeFileSync(path.join(PACKAGE_DIR, 'tests/i18n/differential-sweep.test.tsx'), SWEEP_TEST);
  console.log(`differential: ${headline.length} headline and ${sweep.length} sweep cases from Electron ${source.electron} (ICU ${source.icu}, ${source.timeZone})`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (process.argv[2] !== '--write') {
  for (const file of ['tests/i18n/differential.test.tsx', 'tests/i18n/differential-sweep.test.tsx']) {
    execFileSync(path.join(PACKAGE_DIR, 'scripts/nsh'), ['test', file], { cwd: PACKAGE_DIR, stdio: 'inherit' });
  }
}
