import { expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const legacyError = z.enum(['failed', 'unavailable', 'trust']).nullable();
const legacyRefresh = z.object({ error: legacyError, needed: z.boolean(), running: z.boolean(), nextAllowedAt: z.number().nullable() });

it('persists separate summary errors for no choice, failed discovery and a selected model that cannot answer', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lead-summary-'));
  vi.stubEnv('OPENCHAMBER_DATA_DIR', dir);
  const { createLeadJournal } = await import('./journal.js');
  const { createLeadOverview } = await import('./overview.js');
  const { configureOpenCodeRuntimeProviders, resetOpenCodeRuntimeProviders } = await import('../small-model/client.js');
  const { setUnavailableRetryDelaysForTest } = await import('../small-model/index.js');
  const journal = createLeadJournal(dir, message => new Error(message));
  let now = 1_000_000;
  const overview = createLeadOverview({
    now: () => now,
    journal, listPools: () => [], readWatch: () => [], eligible: () => true,
    clock: () => ({ active: false, activeMs: 0 }),
  });
  const model = { id: 'tiny', modelID: 'tiny', providerID: 'local', enabled: true, limit: { context: 8000, output: 4000 } };
  const facts = { questions: [], published: [], board: {
    at: 1000, complete: true, closedTasks: 1, unread: [], items: [],
    spend: { tokens: null, cost: null, missing: 0, own: null },
  } };
  const check = async (owner, error, reason, delay = 30_000) => {
    const result = await overview.refreshOverview(owner, dir, facts);
    expect(legacyRefresh.parse(result.refresh)).toEqual({ needed: true, running: false, error, nextAllowedAt: now + delay });
    expect(result.refresh.reason).toBe(reason);
    expect(overview.overview(owner, undefined, facts).refresh).toEqual(result.refresh);
    const row = journal.database().get('SELECT * FROM lead_summaries WHERE owner=?', [owner]);
    expect(legacyError.parse(row.error)).toBe(error);
  };
  let discovery = true;
  let catalog = true;
  const generate = vi.fn(() => Response.json({ _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Unavailable' }, { status: 503 }));
  const reply = data => Response.json({ location: { directory: dir }, data });
  vi.stubGlobal('fetch', async input => {
    switch (new URL(input instanceof Request ? input.url : input).pathname) {
      case '/api/plugin': return reply([{ id: 'core' }]);
      case '/api/model': return catalog ? reply([model, { ...model, id: 'other', modelID: 'other' }]) : Response.json({}, { status: 503 });
      case '/api/agent/title': return discovery ? reply({ id: 'title' }) : Response.json({}, { status: 404 });
      case '/api/experimental/generate/text': return generate();
      default: throw new Error('Unexpected OpenCode request');
    }
  });
  configureOpenCodeRuntimeProviders({ buildOpenCodeUrl: () => 'http://localhost', getOpenCodeAuthHeaders: () => ({}) });
  setUnavailableRetryDelaysForTest([]);
  try {
    await check('ses_empty', 'unavailable', 'not-configured');
    discovery = false;
    await check('ses_unknown', 'failed');
    const select = id => writeFile(path.join(dir, 'settings.json'), JSON.stringify({ smallModelUseDefault: false, smallModelOverride: `local/${id}` }));
    await select('tiny');
    catalog = false;
    await check('ses_catalog', 'failed');
    catalog = true;
    await select('missing');
    await check('ses_missing', 'unavailable', 'no-response');
    expect(generate).not.toHaveBeenCalled();
    await select('tiny');
    await check('ses_offline', 'unavailable', 'no-response', 900_000);
    await check('ses_offline', 'unavailable', 'no-response', 900_000);
    expect(generate).toHaveBeenCalledTimes(1);
    generate.mockReturnValueOnce(reply({ text: '' }));
    await check('ses_blank', 'unavailable', 'no-response', 900_000);
    generate.mockReturnValueOnce(Response.json({ code: 'opencode_trust_required', directory: dir }, { status: 403 }));
    await check('ses_trust', 'trust', undefined, 900_000);
    generate.mockImplementation(() => reply({ text: 'The task is complete.' }));
    now++;
    const success = { summary: 'The task is complete.', refresh: { error: null, needed: false } };
    expect(await overview.refreshOverview('ses_empty', dir, facts)).toMatchObject(success);
    expect(await overview.refreshOverview('ses_missing', dir, facts)).toMatchObject(success);
    await select('other');
    expect(await overview.refreshOverview('ses_offline', dir, facts)).toMatchObject(success);
    expect(generate).toHaveBeenCalledTimes(6);
    expect(journal.database().all('SELECT owner FROM lead_summary_failures WHERE owner=?', ['ses_offline'])).toEqual([]);
    now += 30_000;
    expect(await overview.refreshOverview('ses_catalog', dir, facts)).toMatchObject(success);
    journal.remove('ses_blank');
    expect(journal.database().all('SELECT owner FROM lead_summary_failures WHERE owner=?', ['ses_blank'])).toEqual([]);
  } finally {
    setUnavailableRetryDelaysForTest();
    configureOpenCodeRuntimeProviders(null);
    resetOpenCodeRuntimeProviders();
    overview.stop();
    journal.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(dir, { force: true, recursive: true });
  }
});
