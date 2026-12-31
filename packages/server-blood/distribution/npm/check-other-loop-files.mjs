import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const previous = process.env.HOME;
  const home = await mkdtemp(join(tmpdir(), 'loop-files-'));
  process.env.HOME = home;
  try {
    const load = name => import(pathToFileURL(resolve(root, `lib/scheduled-tasks/${name}.js`)));
    const loops = await load('loops');
    const { createPersonalLoopFiles } = await load('personal-loop-files');
    const personal = createPersonalLoopFiles(home, 100000);
    const project = join(home, 'work');
    const folder = join(project, '.agents', 'loops');
    await mkdir(folder, { recursive: true });
    const document = (name, body) => `---\nname: ${name}\nschedule: "0 0 * * *"\nmodel: p/model/sub\ntimezone: UTC\nagent: test\ncheck: "echo ok"\nenabled: true\n---\n${body}\n`;
    const content = Buffer.from(document('shared', 'import'));
    assert.equal(await personal.importFile('import.md', content, value => value === null), 'applied');
    const imported = join(personal.root, 'import.md');
    await writeFile(join(personal.root, 'local.md'), document('shared', 'local'));
    const file = join(folder, 'task.md');
    await writeFile(file, document('shared', 'project'));
    await symlink(personal.root, join(home, 'alias'));
    assert.equal(loops.isLoopCheckApproved(join(home, 'alias/import.md'), 'echo ok', {}), false);
    const initial = loops.discoverLoops(project);
    assert.deepEqual(initial.map(row => row.definition.execution.prompt), ['import', 'project']);
    assert.equal(initial[0].definition.enabled, false);
    assert.equal(initial[1].definition.execution.modelID, 'model/sub');
    const approvals = { [file]: initial[1].fingerprint };
    assert.equal(loops.isLoopCheckApproved(file, 'echo ok', approvals), true);
    assert.equal(loops.isLoopCheckApproved(file, 'echo other', approvals), false);
    assert.equal(loops.setLoopFileEnabled(imported, true), true);
    assert.equal(loops.isLoopCheckApproved(imported, 'echo ok', {}), true);
    await writeFile(file, document('shared', 'new'));
    assert.equal(loops.isLoopCheckApproved(file, 'echo ok', approvals), false);
    const updated = await loops.readProjectLoops(project, {});
    assert.equal(updated[0].definition.enabled, true);
    return [initial, updated].map(rows => rows.map(({ filePath, ...row }) => ({ path: filePath.slice(home.length), ...row })));
  } finally {
    if (previous === undefined) delete process.env.HOME;
    else process.env.HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Loop parsing, user and project precedence, imported holds, approval and fingerprint invalidation match');
