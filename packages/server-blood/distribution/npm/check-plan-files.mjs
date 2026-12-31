import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/project-context/${file}.js`);
const oracle = file => resolve(reference, 'lib/project-context', `${file}.js`);

async function sample(root, dir) {
  const files = await import(pathToFileURL(root('plan-file')).href);
  const { createPlanSummaryCache } = await import(pathToFileURL(root('plan-progress')).href);
  const { summaryOf } = createPlanSummaryCache({ fsPromises: fs, parseTitle: text => text.slice(0, 7) });
  const path = join(dir, 'plan');
  const alias = join(dir, 'alias');
  const raw = '# Title\r\n## STEPS\r- [x] first\n### Sub\n + [ ] second\n## End\n- [X] ignored';
  await fs.writeFile(path, raw);
  await fs.symlink(path, alias);
  assert.equal(await files.writePlanFile(fs, alias, 'ignored'), null);
  const summary = await summaryOf(path);
  assert.equal(await summaryOf(path), summary);
  assert.deepEqual(summary.progress, { done: 1, total: 2 });
  assert.equal(await files.writePlanFile(fs, path, 'new', 'stale'), 'changed');
  assert.equal(await files.writePlanFile(fs, path, 'new', raw), 'written');
  assert.equal(await files.readPlanFile(fs, path), 'new');
  assert.equal((await summaryOf(path)).progress, null);
  await fs.writeFile(path, 'é'.repeat(files.PLAN_FILE_MAX_BYTES / 2));
  assert.equal(Buffer.byteLength(await files.readPlanFile(fs, path)), files.PLAN_FILE_MAX_BYTES);
  await fs.appendFile(path, '!');
  await assert.rejects(files.readPlanFile(fs, path), { status: 413, code: 'plan_file_too_large' });
  const truncated = await summaryOf(path);
  await fs.unlink(path);
  assert.equal(await summaryOf(path), null);
  return [summary.title, summary.progress, truncated.title, truncated.progress];
}
async function run(root) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'plan-files-'));
  try { return await sample(root, dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await run(installed), await run(oracle));
console.log('Plan file byte bounds, conditional writes, symlink refusal, progress and cache identity match');
