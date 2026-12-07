import fs from 'node:fs/promises';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { proveAdapter } from '../test-support/adapter-proof.js';
import { knowledgePair, projectScope } from '../test-support/knowledge.js';
import { createNotesTodosSyncAdapters } from './notes.js';
import { parseJsonItem } from './support.js';

const idOf = (key: string) => key.slice(key.indexOf('/') + 1);
proveAdapter({
  namespace: 'notes', factory: createNotesTodosSyncAdapters,
  async seed({ projectContextRuntime, project }) {
    const { note } = await projectContextRuntime.createNote(project, { body: 'First note' });
    return `${projectScope}/${note.id}`;
  },
  async edit({ projectContextRuntime, project }, key) { await projectContextRuntime.updateNote(project, idOf(key), { body: 'Updated note' }); },
  async racingEdit({ projectContextRuntime, project }, key) { await projectContextRuntime.updateNote(project, idOf(key), { pinned: true }); },
  checkMerge(item) {
    expect(parseJsonItem(item, z.record(z.string(), z.json()))).toMatchObject({ body: 'Updated note', pinned: true });
  },
  async remove({ projectContextRuntime, project }, key) { await projectContextRuntime.deleteNote(project, idOf(key)); },
  async corrupt({ projectContextRuntime, project }) { await fs.writeFile(projectContextRuntime.contextPathFor(project), '{'); },
});

it('lists a path-only project note as machine-bound without uploading it', async () => {
  const pair = await knowledgePair(createNotesTodosSyncAdapters, false);
  const { b, server } = pair;
  try {
    await b.attach(true);
    const { note } = await b.projectContextRuntime.createNote(b.project, { body: 'Only in this checkout' });
    await b.engine.syncNamespace('notes');
    expect(b.engine.status().namespaces.notes?.skipped).toEqual([{ key: `${b.project}/${note.id}`, title: note.id, reason: 'machine-bound' }]);
    expect(server.rows('notes')).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it('defers notes until the project has personal storage and keeps independent offline edits', async () => {
  const pair = await knowledgePair(createNotesTodosSyncAdapters, false);
  const { a, b } = pair;
  const status = () => b.engine.status().namespaces.notes;
  try {
    const first = (await a.projectContextRuntime.createNote(a.project, { body: 'One', origin: { sessionId: 'original_session' } })).note;
    const second = (await a.projectContextRuntime.createNote(a.project, { body: 'Two' })).note;
    await a.engine.syncNamespace('notes');
    await b.engine.syncNamespace('notes');
    expect(status()?.deferred).toHaveLength(2);
    await b.attach();
    b.repoMode(true);
    await b.engine.syncNamespace('notes');
    expect(status()?.deferred).toHaveLength(2);
    expect(await b.adapter('notes').list()).toEqual({ scopes: [{ id: projectScope, complete: false }], items: [] });
    b.repoMode(false);
    await b.engine.syncNamespace('notes');
    expect((await b.projectContextRuntime.readContext(b.project)).notes).toContainEqual(first);
    await a.projectContextRuntime.updateNote(a.project, first.id, { body: 'One edited on A' });
    await b.projectContextRuntime.updateNote(b.project, second.id, { body: 'Two edited on B' });
    await a.engine.syncNamespace('notes');
    await b.engine.syncNamespace('notes');
    await a.engine.syncNamespace('notes');
    for (const machine of [a, b]) {
      expect((await machine.projectContextRuntime.readContext(machine.project)).notes.map(({ body }) => body).sort())
        .toEqual(['One edited on A', 'Two edited on B']);
    }
  } finally {
    await pair.stop();
  }
});
