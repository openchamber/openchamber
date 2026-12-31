import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/handover.js')));
const log = [];
for (const mode of ['ok', 'idle', 'gone', 'subagent', 'revert', 'not-lead', 'busy', 'other', 'stale', 'update', 'synthetic', 'restore', 'register']) {
  const cause = new Error(mode);
  const permissions = [{ action: 'read', resource: '*', effect: 'allow' }];
  const state = { parent: { openchamber: { lead: { at: 1 } } }, child: {} };
  const failure = new Set([cause]);
  const options = {
    resolveSessionDirectory: async id => mode === 'gone' && id === 'child' ? null : `/${id}`,
    readSessionMetadata: async id => mode === 'not-lead' ? {} : state[id],
    isBusy: async () => { if (mode === 'busy') throw cause; return mode !== 'idle'; },
    now: () => 99,
    openCode: dir => ({
      session: {
        get: async () => ({ title: 'The work', permissions, parentID: mode === 'subagent' ? 'top' : null, revert: mode === 'revert' }),
        update: async request => {
          log.push(request);
          if (request.permissions.length === 1) assert.equal(request.permissions, permissions);
        },
        synthetic: async request => {
          log.push([dir, request]);
          if (mode === 'synthetic' || mode === 'restore') throw cause;
        },
      },
      message: { list: async () => {
        if (mode === 'idle') throw cause;
        return { data: [{ id: 'm', type: 'assistant' }, { id: 'i', type: 'idle' }] };
      } },
    }),
    updateMetadata: async (id, decide, dir) => {
      if (mode === 'update') throw cause;
      if (mode === 'stale') state[id] = state.parent;
      const patch = decide(state[id]);
      log.push([id, dir, patch]);
      if (mode === 'restore' && patch?.openchamber.parentID === null) throw new Error('restore failed');
      if (patch) state[id] = patch;
      return { changed: !!patch };
    },
    registerResult: async input => { log.push(input); if (mode === 'register') throw cause; },
    createError: (message, status) => { const error = Object.assign(new Error(message), { status }); failure.add(error); return error; },
    warn: (...args) => log.push(args),
  };
  const { handOver } = api.createLeadHandover(options);
  const attempt = handOver('child', mode === 'other' ? 'child' : 'parent');
  if (['ok', 'idle', 'busy', 'register'].includes(mode)) assert.deepEqual(await attempt, { sessionId: 'child', leadId: 'parent' });
  else await assert.rejects(attempt, e => { log.push([e.message, e.status]); return failure.has(e); });
  if (mode === 'synthetic') assert.equal(state.child.openchamber.parentID, null);
}
console.log(createHash('sha256').update(JSON.stringify(log)).digest('hex'));
