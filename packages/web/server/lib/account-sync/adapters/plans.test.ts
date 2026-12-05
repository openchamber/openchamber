import fs from 'node:fs/promises';

import { expect, it } from 'vitest';

import { proveAdapter } from '../test-support/adapter-proof.js';
import { knowledgePair, projectScope } from '../test-support/knowledge.js';
import { createPlansSyncAdapter, planDiff } from './plans.js';

const idOf = (key: string) => key.slice(key.indexOf('/') + 1);
const original = '# Plan\n\nFirst paragraph.\n\nLast paragraph.\n';
const top = original.replace('First paragraph.', 'Updated first.');
const bottom = original.replace('Last paragraph.', 'Updated last.');
const factory = (machine: Parameters<typeof createPlansSyncAdapter>[0]) => [createPlansSyncAdapter(machine)];
proveAdapter({
  namespace: 'plans', factory,
  async seed({ projectContextRuntime, project }) {
    const { plan } = await projectContextRuntime.createPlan(project, { title: 'Plan', body: 'First paragraph.\n\nLast paragraph.' });
    await projectContextRuntime.updatePlan(project, plan.id, { raw: original });
    return `${projectScope}/${plan.id}`;
  },
  async edit({ projectContextRuntime, project }, key) { await projectContextRuntime.updatePlan(project, idOf(key), { raw: top }); },
  async racingEdit({ projectContextRuntime, project }, key) { await projectContextRuntime.updatePlan(project, idOf(key), { raw: bottom }); },
  checkMerge(item) { expect(Buffer.from(item.body).toString()).toBe(top.replace('Last paragraph.', 'Updated last.')); },
  async remove({ projectContextRuntime, project }, key) { await projectContextRuntime.deletePlan(project, idOf(key)); },
  async corrupt({ projectContextRuntime, project }) { await fs.writeFile(projectContextRuntime.contextPathFor(project), '{'); },
});

it('returns only the overlapping edit as a conflict region', async () => {
  const pair = await knowledgePair(factory, true, () => 9_000_000_000_000);
  const { a, b } = pair;
  try {
    const { plan } = await a.projectContextRuntime.createPlan(a.project, { title: 'Plan', body: 'First paragraph.\n\nLast paragraph.' });
    await a.projectContextRuntime.updatePlan(a.project, plan.id, { raw: original });
    await a.engine.syncNamespace('plans');
    await b.engine.syncNamespace('plans');
    const other = original.replace('First paragraph.', 'B edited first.');
    await a.projectContextRuntime.updatePlan(a.project, plan.id, { raw: top });
    await b.projectContextRuntime.updatePlan(b.project, plan.id, { raw: other });
    await a.engine.syncNamespace('plans');
    await b.engine.syncNamespace('plans');
    const conflict = await b.engine.readConflict('plans', `${projectScope}/${plan.id}`);
    expect(conflict && planDiff(conflict)).toMatchObject({
      clean: false, regions: [{ base: ['First paragraph.\n'], local: ['B edited first.\n'], remote: ['Updated first.\n'] }],
    });
    expect((await b.projectContextRuntime.readPlan(b.project, plan.id))?.raw).toBe(other);
    await b.projectContextRuntime.setPlanPinned(b.project, plan.id, true);
    await b.engine.syncNamespace('plans');
    expect(await b.engine.readConflict('plans', `${projectScope}/${plan.id}`)).not.toBeNull();
    expect((await a.projectContextRuntime.readPlan(a.project, plan.id))?.raw).toBe(top);
    const resolved = original.replace('First paragraph.', 'Chosen text.');
    await b.projectContextRuntime.updatePlan(b.project, plan.id, { raw: resolved });
    await b.engine.syncNamespace('plans');
    expect((await a.projectContextRuntime.readPlan(a.project, plan.id))?.raw).toBe(top);
    const shown = await b.engine.readConflict('plans', `${projectScope}/${plan.id}`);
    expect(await b.engine.resolveConflict('plans', `${projectScope}/${plan.id}`, 'a stale token')).toBe(false);
    expect(await b.engine.resolveConflict('plans', `${projectScope}/${plan.id}`, shown?.token ?? '')).toBe(true);
    await b.engine.syncNamespace('plans');
    await a.engine.syncNamespace('plans');
    expect((await a.projectContextRuntime.readPlan(a.project, plan.id))?.raw).toBe(resolved);
    expect(await b.engine.readConflict('plans', `${projectScope}/${plan.id}`)).toBeNull();
  } finally {
    await pair.stop();
  }
});

it('imports a plan at the normal creation limit with its heading intact', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const body = 'x'.repeat(200_000);
    const { plan } = await a.projectContextRuntime.createPlan(a.project, { title: 'Plan', body });
    await a.engine.syncAll();
    await b.engine.syncAll();
    const imported = await b.projectContextRuntime.readPlan(b.project, plan.id);
    expect(imported?.body).toBe(body);
    if (!imported) throw new Error('Expected the imported plan');
    const resolution = imported.raw.replace('# Plan', '# Final plan');
    await b.projectContextRuntime.updatePlan(b.project, plan.id, { raw: resolution }, { expectedRaw: imported.raw });
    await expect(b.projectContextRuntime.updatePlan(b.project, plan.id, { raw: 'x'.repeat(800_001) })).rejects.toThrow('Plan markdown is too large');
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect((await a.projectContextRuntime.readPlan(a.project, plan.id))?.raw).toBe(resolution);
  } finally {
    await pair.stop();
  }
});
