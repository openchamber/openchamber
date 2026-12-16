import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPrWatchRuntime } from '../pr-watch/runtime.js';
import { savedFingerprint } from './saved.js';
import { createWorkflowServices } from './services.js';
import { createTriggerStore, triggerKeyOf } from './triggers/store.js';

const tempDirs = [];
const servicesList = [];
const runtimesList = [];

const makeDir = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-workflow-services-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(async () => {
  while (servicesList.length) await servicesList.pop().shutdown();
  while (runtimesList.length) runtimesList.pop().stop();
  while (tempDirs.length) await fs.rm(tempDirs.pop(), { recursive: true, force: true });
});

const PR_URL = 'https://github.com/acme/app/pull/42';

const PR_WORKFLOW_SCRIPT = `export const meta = {
  name: 'watch-pr',
  description: 'Watch a PR',
  phases: ['Check'],
  triggers: [{ event: 'pr', args: { url: '${PR_URL}' } }],
};
return { ok: true };
`;

const createFixture = async () => {
  const root = await makeDir();
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  await fs.mkdir(path.join(projectDir, '.openchamber', 'workflows'), { recursive: true });
  await fs.writeFile(path.join(projectDir, '.openchamber', 'workflows', 'watch-pr.js'), PR_WORKFLOW_SCRIPT, 'utf8');

  const triggerStore = createTriggerStore({ fsPromises: fs, path, dataDir });
  const key = triggerKeyOf(projectDir, 'watch-pr');
  await triggerStore.update({ key, directory: projectDir, name: 'watch-pr', approved: null, queue: [] }, (entry) => {
    entry.approved = savedFingerprint(PR_WORKFLOW_SCRIPT);
  });

  let connected = false;
  const statusListeners = new Set();
  const openCodeHub = {
    isConnected: () => connected,
    subscribeEvent: () => () => {},
    subscribeStatus: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    connect: () => {
      connected = true;
      for (const listener of [...statusListeners]) listener({ type: 'connect' });
    },
    disconnect: () => { connected = false; },
  };

  const prWatch = createPrWatchRuntime({
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    dataDir,
    fetchImpl: vi.fn(async () => Response.json({ data: {} })),
  });
  runtimesList.push(prWatch);

  const extensionWaits = {
    load: vi.fn(async () => undefined),
    snapshot: vi.fn(() => ({ revision: 0, waits: [] })),
    startWait: vi.fn(async () => undefined),
    stopWaits: vi.fn(async () => undefined),
  };

  const services = createWorkflowServices({
    dataDir,
    fsPromises: fs,
    path,
    agentSessions: {
      start: vi.fn(async () => ({ sessionId: 'ses_agent', afterIdleId: null })),
      followUp: vi.fn(async () => undefined),
      attach: vi.fn(async () => ({ state: 'completed', text: 'ok' })),
      interrupt: vi.fn(async () => undefined),
      readUsage: vi.fn(async () => null),
      sessionGone: vi.fn(async () => false),
    },
    postSynthetic: vi.fn(async () => undefined),
    broadcast: vi.fn(),
    isEnabled: async () => true,
    startsWithoutApproval: async () => false,
    onQuestionChange: vi.fn(),
    pushQuestion: vi.fn(async () => undefined),
    readSettings: async () => null,
    extensionWaits,
    prWatch,
    openCodeHub,
    webhooks: {
      relayBase: async () => null,
      sign: async () => ({ serverId: 'srv', timestamp: 0, signature: 'sig' }),
      decrypt: async () => ({}),
      publicKey: async () => null,
      isBlocked: () => false,
      forcesReadOnly: () => false,
      registerGitHubWebhook: async () => ({}),
      fetchImpl: vi.fn(),
    },
  });
  servicesList.push(services);

  return { projectDir, openCodeHub, prWatch, extensionWaits, services };
};

describe('createWorkflowServices startup ordering', () => {
  it('does not arm triggers before start() or before OpenCode connects, and arms PR triggers cleanly after attach + connect', async () => {
    const { projectDir, openCodeHub, prWatch, services } = await createFixture();
    const watchSpy = vi.spyOn(prWatch, 'watch');

    // Construction alone must not arm triggers or touch prWatch before attach().
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(watchSpy).not.toHaveBeenCalled();

    // Even after start() is invoked, triggers wait for OpenCode hub connect.
    const started = services.start();
    const beforeConnect = await services.triggers.describe(projectDir);
    expect(beforeConnect[0].approval).toBe('on');
    const { name, fingerprint } = beforeConnect[0];
    await expect(services.triggers.setEnabled({ directory: projectDir, name, enabled: true, fingerprint }))
      .resolves.toMatchObject({ approval: 'on' });
    expect(watchSpy).not.toHaveBeenCalled();

    // Server wiring completes (prWatch.attach), then OpenCode connects.
    const trackedItems = {
      setServerInterest: vi.fn(),
      subscribe: vi.fn(() => () => {}),
    };
    const readers = {
      sourceControl: vi.fn(async () => ({
        status: 'ok',
        pulls: [{ number: 42, state: 'open', title: 'Test PR', headSha: 'abc', checks: { state: 'pending' }, mergeableState: 'clean', activity: 0 }],
      })),
    };
    prWatch.attach({ trackedItems, readers });

    openCodeHub.connect();
    await started;

    expect(watchSpy).toHaveBeenCalledTimes(1);
    const described = await services.triggers.describe(projectDir);
    expect(described[0].triggers[0].error).toBeNull();
    expect(prWatch.snapshot().watches).toHaveLength(1);

    const [{ sessionID: owner }] = prWatch.snapshot().watches;
    openCodeHub.disconnect();
    await expect(services.triggers.receiveWake(owner, { description: 'PR updated', metadata: {} }, 'delivery-1'))
      .rejects.toThrow('OpenCode is not ready');
  });

  it('does not arm triggers if shutdown() is called before OpenCode connects, and unblocks receiveWake', async () => {
    const { openCodeHub, prWatch, services } = await createFixture();
    const watchSpy = vi.spyOn(prWatch, 'watch');

    const started = services.start();
    const wake = expect(services.triggers.receiveWake('wftrigger_abc123', { description: 'test', metadata: {} }, 'key_1'))
      .rejects.toThrow('Workflow triggers are shutting down');

    await services.shutdown();
    await started;
    await wake;

    openCodeHub.connect();
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(watchSpy).not.toHaveBeenCalled();
  });
});
