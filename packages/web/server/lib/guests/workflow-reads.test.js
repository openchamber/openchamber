import express from 'express';
import request from 'supertest';
import { describe, expect, it, mock } from 'bun:test';
import { registerGuestWorkflowReads } from './workflow-reads.js';

const localSession = 'ses_local';
const installation = 'installation-1';
const run = {
  id: 'wf_run', parentSessionId: localSession, directory: '/project', name: 'a'.repeat(90), description: 'b'.repeat(600),
  state: 'running', attempt: 1, createdAt: 1, phases: ['c'.repeat(140)],
  agents: [{ key: 'private-key', phase: null, state: 'running', sessionId: null, prompt: 'private-prompt' }],
  result: 'private-result', trigger: { secret: 'private-trigger' },
};

const setup = () => {
  const app = express();
  let guest = { id: 'guest', storageId: installation, enabled: true, capabilities: ['workflows'], capabilityGrants: ['workflows'] };
  const list = mock(async () => [run]);
  const resolveSessionDirectory = async (id) => id === localSession ? '/project' : id === 'ses_remote' ? '/nodes/123456789abc/project' : null;
  registerGuestWorkflowReads(app, {
    loadGuest: async (id) => id === guest?.id ? guest : null,
    resolveSessionDirectory,
    resolveProjectId: async (directory) => directory === '/project/worktree' ? '/project' : directory,
    list,
    isEnabled: async () => true,
  });
  const call = (fields = {}) => request(app).post('/api/guests/guest/workflow-reads')
    .send({ storageId: installation, operation: 'list', sessionId: localSession, ...fields });
  return { call, list, setGuest: (fields) => { guest = { ...guest, ...fields }; } };
};

describe('workflow reads for extension frames', () => {
  it('refuses a different installation, disabled or undeclared access, and paired sessions', async () => {
    const { call, list, setGuest } = setup();
    await call({ storageId: 'retired' }).expect(404);
    await call({ sessionId: 'missing' }).expect(404);
    await call({ sessionId: 'ses_remote' }).expect(403).expect(({ body }) => expect(body.error).toBe('UNSUPPORTED'));
    setGuest({ enabled: false });
    await call().expect(403);
    setGuest({ enabled: true, capabilities: [] });
    await call().expect(403);
    setGuest({ capabilities: ['workflows', 'files'] });
    await call().expect(403);
    expect(list).not.toHaveBeenCalled();
  });

  it('refuses a refresh after withdrawal and never returns data read during withdrawal', async () => {
    const { call, list, setGuest } = setup();
    await call().expect(200);
    list.mockImplementationOnce(async () => {
      setGuest({ capabilityGrants: [] });
      return [run];
    });
    await call().expect(403).expect(({ body }) => {
      expect(body.error).toBe('NOT_GRANTED');
      expect(body).not.toHaveProperty('runs');
    });
    await call().expect(403);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('caps the page and projects only the public fields on each run', async () => {
    const { call, list } = setup();
    list.mockResolvedValue(Array.from({ length: 101 }, (_, index) => ({ ...run, id: `wf_${index}` })));
    const { body } = await call().expect(200);
    expect(body.runsTotal).toBe(101);
    expect(body.complete).toBe(false);
    expect(body.runs).toHaveLength(100);
    expect(body.runs[0].id).toBe('wf_1');
    expect(body.runs[0].name).toHaveLength(64);
    expect(body.runs[0].description).toHaveLength(500);
    expect(body.runs[0].phases[0]).toHaveLength(120);
    expect(body.runs[0].agents).toEqual([{ index: 0, phase: null, state: 'running', sessionId: null, startedAt: null, endedAt: null }]);
    expect(body.runs[0]).not.toHaveProperty('directory');
    expect(body.runs[0]).not.toHaveProperty('trigger');
    expect(body.runs[0]).not.toHaveProperty('result');
    const older = await call({ runsOffset: 100 }).expect(200);
    expect(older.body.runs.map(({ id }) => id)).toEqual(['wf_0']);
  });

  it('authorizes opening only a run in the requested session and both project scopes', async () => {
    const { call, list } = setup();
    const input = { operation: 'open', runId: run.id, frameDirectory: '/project/worktree', visibleDirectory: '/project' };
    await call(input).expect(200, { allowed: true });
    await call({ ...input, visibleDirectory: '/another' }).expect(403);
    await call({ ...input, frameDirectory: '/nodes/123456789abc/project' }).expect(403);
    list.mockResolvedValueOnce([{ ...run, parentSessionId: 'ses_other' }]);
    await call(input).expect(404);
  });
});
