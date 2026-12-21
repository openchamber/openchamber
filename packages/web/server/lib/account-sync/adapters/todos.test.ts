import fs from 'node:fs/promises';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { proveAdapter } from '../test-support/adapter-proof.js';
import { knowledgePair, projectScope } from '../test-support/knowledge.js';
import { createNotesTodosSyncAdapters } from './notes.js';
import { createPlansSyncAdapter } from './plans.js';
import { parseJsonItem } from './support.js';

const idOf = (key: string) => key.slice(key.indexOf('/') + 1);
proveAdapter({
  namespace: 'todos', factory: createNotesTodosSyncAdapters,
  async seed({ projectContextRuntime, project }) {
    const { todo } = await projectContextRuntime.createTodo(project, { text: 'First task' });
    return `${projectScope}/${todo.id}`;
  },
  async edit({ projectContextRuntime, project }, key) { await projectContextRuntime.updateTodo(project, idOf(key), { text: 'Updated task' }); },
  async racingEdit({ projectContextRuntime, project }, key) { await projectContextRuntime.updateTodo(project, idOf(key), { completed: true }); },
  checkMerge(item) {
    expect(parseJsonItem(item, z.record(z.string(), z.json()))).toMatchObject({ text: 'Updated task', completed: true });
  },
  async remove({ projectContextRuntime, project }, key) { await projectContextRuntime.deleteTodo(project, idOf(key)); },
  async corrupt({ projectContextRuntime, project }) { await fs.writeFile(projectContextRuntime.contextPathFor(project), '{'); },
});

it('holds a todo until its plan and its predecessor are available', async () => {
  const pair = await knowledgePair((machine) => [...createNotesTodosSyncAdapters(machine), createPlansSyncAdapter(machine)]);
  const { a, b } = pair;
  try {
    const { plan } = await a.projectContextRuntime.createPlan(a.project, { title: 'Steps', body: 'Do the work' });
    const first = (await a.projectContextRuntime.createTodo(a.project, { text: 'First', planId: plan.id })).todo;
    const second = (await a.projectContextRuntime.createTodo(a.project, { text: 'Second', planId: plan.id, dependsOn: [first.id] })).todo;
    await a.engine.syncAll();
    await b.engine.syncNamespace('todos');
    expect(b.engine.status().namespaces.todos?.deferred).toHaveLength(2);
    await b.engine.syncNamespace('plans');
    const incoming = await a.adapter('todos').read(`${projectScope}/${second.id}`);
    expect(await b.adapter('todos').apply([{
      type: 'put', scope: projectScope, key: `${projectScope}/${second.id}`, item: incoming.item, expectedRevision: null,
    }])).toMatchObject([{ result: 'deferred' }]);
    await b.engine.syncNamespace('todos');
    await b.engine.syncNamespace('todos');
    expect((await b.projectContextRuntime.readContext(b.project)).todos).toEqual(expect.arrayContaining([first, second]));
    expect(b.engine.status().namespaces.todos?.deferred).toEqual([]);
  } finally {
    await pair.stop();
  }
});
