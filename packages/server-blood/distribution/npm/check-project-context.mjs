import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { composeProjectStorage } = await load('project-identity/project-storage');
  const { withProjectContextUserOrigin } = await load('project-context/runtime');
  const root = await fs.mkdtemp(path.join(tmpdir(), 'projects-'));
  const events = [];
  const id = 'project';
  try {
    const storage = composeProjectStorage({ dataDir: root, projectsDirPath: path.join(root, 'projects'),
      onContextChanged: key => events.push(key), adoptEnvironment: async () => {} });
    await storage.startProjectIdentities(async () => []);
    assert.deepEqual(storage.projectIdsSharingStorage(id), [id]);
    const { projectContextRuntime: context, projectConfigRuntime: config } = storage;
    await config.updateProjectSetup(id, { projectPath: root });
    const off = context.subscribe(hint => events.push(hint?.origin ?? 'system'));
    const plan = await withProjectContextUserOrigin(() => context.createPlan(id, { title: 'Run', body: '- [ ] read' }));
    assert.equal(plan.plan, plan.context.plans[0]);
    assert.equal(events.at(-1), 'user');
    const planId = plan.plan.id;
    const initial = await context.readPlan(id, planId);
    await assert.rejects(context.updatePlan(id, planId, { raw: 'test' }, { expectedRaw: 'old' }), { status: 409 });
    const edit = await context.updatePlan(id, planId, { raw: '# New\n\n- [x] read\n' }, { expectedRaw: initial.raw });
    assert.equal(edit.title, 'New');
    const first = await context.createTodo(id, { id: 'a', text: 'one', planId });
    assert.equal(first.todo, first.context.todos[0]);
    await context.createTodo(id, { id: 'b', text: 'two', planId, dependsOn: ['a', 'a'] });
    await assert.rejects(context.updateTodo(id, 'a', { dependsOn: ['b'] }), { status: 400, message: 'Dependencies cannot form a cycle' });
    await assert.rejects(context.updateTodo(id, 'a', { dependsOn: ['z'] }), { status: 400, message: 'Dependency z not found' });
    const ordered = await context.updateTodo(id, 'a', { completed: true });
    assert.deepEqual(ordered.todos.map(row => row.id), ['b', 'a']);
    const note = await context.createNote(id, { body: 'hello', planId });
    assert.equal(note.note, note.context.notes[0]);
    await assert.rejects(context.updateNote(id, note.note.id, { body: 'bye' }, { expectedBody: 'old' }), { status: 409 });
    await context.setPlanSession(id, planId, { sessionId: 'session' });
    const moved = await context.sharePlan(id, planId);
    assert.equal(moved.plan.session.sessionId, 'session');
    assert.equal(moved.plan.source, 'shared');
    assert.equal((await context.unsharePlan(id, planId)).plan.source, 'personal');
    await config.updateProjectSetup(id, { notesTodosInRepository: true });
    await assert.rejects(context.saveTodos(id, [], { store: ordered.notesTodosStore }), { status: 409 });
    const repo = await context.readContext(id);
    assert.match(repo.notesTodosStore, /^repository:/);
    assert.equal(repo.todos.length, 2);
    assert.equal(repo.notes[0].body, 'hello');
    await config.updateProjectSetup(id, { notesTodosInRepository: false });
    await context.deleteTodo(id, 'a');
    const removed = await context.deletePlan(id, planId);
    assert.equal(removed.context.notes[0].planId, undefined);
    assert.equal(removed.context.todos[0].dependsOn, undefined);
    off();
    await context.adoptProjectContext(id, 'copy', id);
    const copy = await context.readContext('copy');
    assert.equal(copy.notes[0].id, note.note.id);
    return { events, body: initial.body, title: edit.title, progress: edit.plan.progress, tasks: copy.todos.map(row => row.text) };
  } finally { await fs.rm(root, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)), await exercise(file => path.resolve(reference, file)));
console.log('Storage composition, async origin, plan locking, dependency graph, repository switch and adoption match');
