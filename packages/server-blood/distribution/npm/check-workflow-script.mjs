import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const dir = await fsPromises.mkdtemp(path.join(tmpdir(), 'workflows-'));
const prefix = '/* 🛠 */ export const meta = {name:"test", description:`Example`, args:{ n:{type:"integer",default:-3} }};';
async function exercise(root) {
  const load = name => import(pathToFileURL(root(`lib/workflows/${name}.js`)).href);
  const { parseWorkflowScript: parse, plannedPhases, WorkflowScriptError } = await load('script');
  const { createSavedWorkflows, savedFingerprint } = await load('saved');
  const source = `${prefix}\nconst x: number = args.n; phase("test"); phase("test"); return x;`;
  const parsed = parse(source);
  assert(parsed.typescript);
  assert.deepEqual(plannedPhases(parsed), ['test']);
  const explicit = parse('export const meta = {name:"sample",description:"ok",phases:[" start "]};');
  assert.equal(plannedPhases(explicit), explicit.meta.phases);
  const errors = ['/*', `${prefix}\nmissing();`, prefix.replace('-3', 'value()'), prefix.replace('-3', '"3"'),
    prefix.replace('name:', '["name"]:'), `${prefix}\nconst x = ;`].map(script => {
    try { parse(script); } catch (error) {
      assert(error instanceof WorkflowScriptError);
      return error.message;
    }
    assert.fail('Expected WorkflowScriptError');
  });
  const saved = createSavedWorkflows({ fsPromises, path });
  await fsPromises.mkdir(path.dirname(saved.pathOf(dir, 'good')), { recursive: true });
  await fsPromises.writeFile(saved.pathOf(dir, 'good'), source);
  await fsPromises.writeFile(saved.pathOf(dir, 'bad'), '/*');
  await assert.rejects(saved.read(dir, '../other'), /saved workflow name/);
  const listing = await saved.list(dir);
  assert.equal(listing[0].error, errors[0]);
  assert.deepEqual(listing[1].parsed, parsed);
  return { parsed, errors, listing, fingerprint: savedFingerprint(await saved.read(dir, 'good')) };
}
try {
  assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)),
    await exercise(file => path.resolve(reference, file)));
} finally {
  await fsPromises.rm(dir, { recursive: true, force: true });
}
console.log('Static workflow metadata, TypeScript, diagnostics, phases and saved file isolation match');
