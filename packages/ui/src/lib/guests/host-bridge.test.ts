import { describe, expect, test } from 'bun:test';

import { HostRequestError, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type GuestStatusControl, type GuestTrackerRequest, type ResolveResultPayload, type StartSessionRequest, type ToastRequest } from '@openchamber/sdk';
import type { GuestFileProxyResult, GuestFileRequest } from './files.ts';
import type { GuestGenerateProxyResult } from './generate.ts';
import type { GuestTrackerProxyResult } from './tracker-reads.ts';

import {
  answerGuestMessage,
  guestSessionLifecyclePhase,
  guestSessionModelId,
  toGuestSessionSnapshot,
} from './host-bridge.ts';

const toast: GuestMessage = {
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: 1,
  type: 'toast',
  id: 'oc-1',
  payload: { kind: 'info', message: 'Hello' },
};

type BridgeEffects = Parameters<typeof answerGuestMessage>[1];
const effects = (overrides: Partial<BridgeEffects> = {}): BridgeEffects => ({
  workspaceRead: overrides.workspaceRead ?? (() => ({ kind: 'projects', state: 'ready', projects: [] })),
  getProjectIcon: overrides.getProjectIcon ?? (async () => ({ kind: 'symbol', symbol: 'folder', color: null })),
  workspaceSubscribe: overrides.workspaceSubscribe ?? (() => {}),
  workspaceUnsubscribe: overrides.workspaceUnsubscribe ?? (() => {}),
  shellsSubscribe: overrides.shellsSubscribe ?? (() => {}),
  shellsUnsubscribe: overrides.shellsUnsubscribe ?? (() => {}),
  shellOutput: overrides.shellOutput ?? (async () => ({ output: '', cursor: 0, skipped: false })),
  shellStop: overrides.shellStop ?? (async () => ({ stopped: true })),
  knowledgeList: overrides.knowledgeList ?? (async ({ projectId }) => ({
    kind: 'knowledge', projectId, state: 'loading', complete: false, plansTotal: 0, todosTotal: 0, plans: [], todos: [],
  })),
  knowledgeSubscribe: overrides.knowledgeSubscribe ?? (() => {}),
  knowledgeUnsubscribe: overrides.knowledgeUnsubscribe ?? (() => {}),
  knowledgeReadPlan: overrides.knowledgeReadPlan ?? (async ({ planId }) => ({ id: planId, title: '', body: '' })),
  knowledgeOpenPlan: overrides.knowledgeOpenPlan ?? (async () => {}),
  workflowRunsList: overrides.workflowRunsList ?? (async ({ sessionId }) => ({ kind: 'workflow-runs', sessionId, state: 'loading', runs: [], runsTotal: 0, complete: false })),
  workflowRunsSubscribe: overrides.workflowRunsSubscribe ?? (() => {}),
  workflowRunsUnsubscribe: overrides.workflowRunsUnsubscribe ?? (() => {}),
  workflowRunOpen: overrides.workflowRunOpen ?? (async () => {}),
  microphoneOpen: overrides.microphoneOpen ?? (async () => {}),
  microphoneClose: overrides.microphoneClose ?? (() => {}),
  pickModel: overrides.pickModel ?? (async () => null),
  storage: overrides.storage ?? (async () => ({ storage: true, op: 'keys', keys: [] })),
  setStatusControls: overrides.setStatusControls ?? (() => {}),
  setStatusSummary: overrides.setStatusSummary,
  openSession: overrides.openSession ?? (() => {}),
  toast: overrides.toast ?? (() => {}),
  notify: overrides.notify ?? (async () => ({ ok: true, result: { delivered: true } })),
  openUrl: overrides.openUrl ?? (async () => true),
  openSurface: overrides.openSurface ?? (() => ({ ok: true })),
  writeClipboard: overrides.writeClipboard ?? (async () => true),
  compose: overrides.compose ?? (() => {}),
  attach: overrides.attach ?? (() => {}),
  startSession: overrides.startSession ?? (async () => ({ sessionId: 'ses-1', sent: 'skipped' })),
  prompt: overrides.prompt ?? (async () => ({ ok: true, result: { sent: 'skipped' } })),
  sessionLink: overrides.sessionLink ?? (async () => {}),
  sessionUnlink: overrides.sessionUnlink ?? (async () => {}),
  close: overrides.close ?? (() => {}),
  oauthStart: overrides.oauthStart ?? (async () => true),
  oauthDisconnect: overrides.oauthDisconnect ?? (async () => true),
  request: overrides.request ?? (async () => ({ ok: true, result: { status: 200, body: '{}' } })),
  serviceRequest: overrides.serviceRequest ?? (async () => ({ ok: true, result: { status: 200, body: '{}' } })),
  serviceStatus: overrides.serviceStatus ?? (async () => ({ ok: true, result: { status: 'ready' as const } })),
  trackerRead: overrides.trackerRead ?? (async () => ({ ok: false, code: 'NOT_GRANTED', message: 'This extension has no tracker.' })),
  file: overrides.file ?? (async () => ({ ok: true, result: { written: true as const } })),
  generate: overrides.generate ?? (async () => ({ ok: true, result: { text: '' } })),
  setBadge: overrides.setBadge ?? (() => {}),
  resize: overrides.resize ?? (() => {}),
  answerBlock: overrides.answerBlock ?? (async () => {}),
  openCommit: overrides.openCommit ?? (async () => ({ ok: true })),
  openWalkthrough: overrides.openWalkthrough ?? (async () => ({ ok: true })),
  resolveResult: overrides.resolveResult ?? (() => {}),
  openPopover: overrides.openPopover ?? (() => {}),
  closePopover: overrides.closePopover ?? (() => {}),
  setPopoverAnchorActive: overrides.setPopoverAnchorActive ?? (() => {}),
});

describe('answerGuestMessage', () => {
  test('passes on where a session should open and refuses a placement it does not know', async () => {
    const opened: unknown[] = [];
    const open = (payload: { messageId?: string; placement?: 'side' | null }) => answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'open-session', id: 'open-1', payload: { sessionId: 'ses_1', ...payload },
    }, effects({ openSession: (...args) => { opened.push(args); } }));
    expect(await open({})).toMatchObject({ ok: true });
    expect(await open({ messageId: 'msg_1', placement: 'side' })).toMatchObject({ ok: true });
    expect(await open({ placement: null })).toMatchObject({ ok: false, code: 'HOST_REJECTED' });
    expect(opened).toEqual([
      ['ses_1', { messageId: undefined, placement: undefined }],
      ['ses_1', { messageId: 'msg_1', placement: 'side' }],
    ]);
  });

  test('answers a model pick with what the user chose, or null when they cancelled', async () => {
    const message: GuestMessage = {
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'pick-model', id: 'pick-1',
      payload: { current: { providerID: 'anthropic', modelID: 'claude-sonnet' } },
    };
    const shown: Array<{ providerID: string; modelID: string } | null> = [];
    const chosen = await answerGuestMessage(message, effects({
      pickModel: async (current) => { shown.push(current); return { providerID: 'openai', modelID: 'gpt' }; },
    }));
    expect(shown).toEqual([{ providerID: 'anthropic', modelID: 'claude-sonnet' }]);
    expect(chosen).toMatchObject({ id: 'pick-1', ok: true, payload: { model: { providerID: 'openai', modelID: 'gpt' } } });

    const cancelled = await answerGuestMessage({ ...message, payload: {} }, effects({
      pickModel: async (current) => { shown.push(current); return null; },
    }));
    expect(shown.at(-1)).toBeNull();
    expect(cancelled).toMatchObject({ id: 'pick-1', ok: true, payload: { model: null } });

    const refused = await answerGuestMessage(message, effects({
      pickModel: () => Promise.reject(new HostRequestError('HOST_REJECTED', 'A model picker is already open.')),
    }));
    expect(refused).toMatchObject({ ok: false, code: 'HOST_REJECTED', error: 'A model picker is already open.' });
  });

  test('returns the project icon the host resolved and reports a refusal', async () => {
    const message: GuestMessage = {
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'project-icon', id: 'icon-1', payload: { projectId: 'proj-1' },
    };
    const icon = await answerGuestMessage(message, effects({
      getProjectIcon: async (projectId) => ({ kind: 'symbol', symbol: projectId === 'proj-1' ? 'code' : 'folder', color: '#123456' }),
    }));
    expect(icon).toMatchObject({
      type: 'result', id: 'icon-1', ok: true,
      payload: { kind: 'symbol', symbol: 'code', color: '#123456' },
    });

    const refused = await answerGuestMessage(message, effects({
      getProjectIcon: async () => { throw new HostRequestError('NOT_FOUND', 'No such project.'); },
    }));
    expect(refused).toMatchObject({ type: 'result', id: 'icon-1', ok: false, code: 'NOT_FOUND', error: 'No such project.' });
  });

  test('answers a tracker read through the proxy and keeps its failure code', async () => {
    const message: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'tracker', id: 'tracker-1', payload: { op: 'list', options: { state: 'open' } } };
    const seen: GuestTrackerRequest[] = [];
    const result = await answerGuestMessage(message, effects({
      trackerRead: async (request) => {
        seen.push(request);
        return { ok: true, result: { op: 'list', result: { connected: false } } };
      },
    }));
    expect(seen).toEqual([{ op: 'list', options: { state: 'open' } }]);
    expect(result).toMatchObject({ type: 'result', id: 'tracker-1', ok: true, payload: { op: 'list', result: { connected: false } } });
    const refused = await answerGuestMessage(message, effects({
      trackerRead: async () => ({ ok: false, code: 'NOT_GRANTED', message: 'This extension has no tracker.' }),
    }));
    expect(refused).toMatchObject({ type: 'result', id: 'tracker-1', ok: false, code: 'NOT_GRANTED', error: 'This extension has no tracker.' });
  });

  test('refuses a tracker request that does not match its schema', async () => {
    // SAFETY: a panel can send any payload; the extra field is exactly what the bridge must refuse.
    const message = {
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'tracker', id: 'tracker-bad',
      payload: { op: 'list', options: { state: 'open', provider: 'linear' } },
    } as GuestMessage;
    let called = false;
    const result = await answerGuestMessage(message, effects({
      trackerRead: async () => {
        called = true;
        return { ok: false, code: 'NOT_GRANTED', message: 'This extension has no tracker.' };
      },
    }));
    expect(called).toBe(false);
    expect(result).toMatchObject({ type: 'result', id: 'tracker-bad', ok: false, code: 'HOST_REJECTED' });
  });

  test('keeps valid tracker replies and rejects an incomplete one', async () => {
    const message: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'tracker', id: 'tracker-2', payload: { op: 'get', id: '10001' } };
    const item = {
      provider: 'ext-jira-tracker', id: '10001', identifier: 'PROJ-1', title: 'Login fails', url: 'https://jira.example/browse/PROJ-1',
      state: { id: '3', name: 'In Progress', category: 'in-progress' as const },
    };
    const valid = await answerGuestMessage(message, effects({
      trackerRead: async () => ({ ok: true, result: { op: 'get', result: { connected: true, item } } }),
    }));
    expect(valid).toMatchObject({ type: 'result', id: 'tracker-2', ok: true, payload: { op: 'get', result: { connected: true, item } } });
    const disconnected = await answerGuestMessage(message, effects({
      trackerRead: async () => ({ ok: true, result: { op: 'get', result: { connected: false } } }),
    }));
    expect(disconnected).toMatchObject({ type: 'result', id: 'tracker-2', ok: true, payload: { op: 'get', result: { connected: false } } });
    const incomplete = await answerGuestMessage(message, effects({
      // SAFETY: a host may break the contract; this is the invalid reply the bridge must refuse.
      trackerRead: async () => ({ ok: true, result: { op: 'get', result: { connected: true } } } as GuestTrackerProxyResult),
    }));
    expect(incomplete).toMatchObject({ type: 'result', id: 'tracker-2', ok: false, code: 'HOST_REJECTED' });
    const mismatched = await answerGuestMessage(message, effects({
      trackerRead: async () => ({ ok: true, result: { op: 'list', result: { connected: false } } }),
    }));
    expect(mismatched).toMatchObject({ type: 'result', id: 'tracker-2', ok: false, code: 'HOST_REJECTED' });
  });

  test('publishes status controls through the frame owner and reports unsupported owners', async () => {
    const controls: GuestStatusControl[] = [{ kind: 'button', id: 'refresh', label: 'Refresh' }];
    const seen: GuestStatusControl[][] = [];
    const message: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'status-controls', id: 'header-1', payload: { controls } };
    const result = await answerGuestMessage(message, effects({ setStatusControls: (next) => { seen.push(next); } }));
    expect(seen).toEqual([controls]);
    expect(result).toMatchObject({ type: 'result', id: 'header-1', ok: true });
    const unsupported = await answerGuestMessage(message, effects({ setStatusControls: () => {
      throw new HostRequestError('UNSUPPORTED', 'Only mounted status frames own header controls.');
    } }));
    expect(unsupported).toMatchObject({ type: 'result', ok: false, code: 'UNSUPPORTED' });
  });

  test('publishes status summary through the frame owner and reports unsupported owners', async () => {
    const seen: Array<[string | null, number]> = [];
    const set: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'status-summary', id: 'summary-1', payload: { summary: 'UTC 10:15', scope: 3 } };
    const clear: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'status-summary', id: 'summary-2', payload: { summary: null, scope: 3 } };
    const first = await answerGuestMessage(set, effects({ setStatusSummary: (next, scope) => { seen.push([next, scope]); } }));
    const second = await answerGuestMessage(clear, effects({ setStatusSummary: (next, scope) => { seen.push([next, scope]); } }));
    expect(seen).toEqual([['UTC 10:15', 3], [null, 3]]);
    expect(first).toMatchObject({ type: 'result', id: 'summary-1', ok: true });
    expect(second).toMatchObject({ type: 'result', id: 'summary-2', ok: true });
    const missingHandler = await answerGuestMessage(set, effects());
    expect(missingHandler).toMatchObject({ type: 'result', id: 'summary-1', ok: false, code: 'UNSUPPORTED' });
    const refused = await answerGuestMessage(set, effects({ setStatusSummary: () => {
      throw new HostRequestError('UNSUPPORTED', 'This frame has no status header.');
    } }));
    expect(refused).toMatchObject({ type: 'result', id: 'summary-1', ok: false, code: 'UNSUPPORTED' });
  });

  test('forwards toast buttons and persistence to the host without awaiting a click', async () => {
    const request: ToastRequest = { kind: 'info', message: 'Summary', copy: { text: 'Source' }, dismiss: true, persistent: true };
    const seen: ToastRequest[] = [];
    const reply = await answerGuestMessage({ ...toast, payload: request }, effects({
      toast: (payload) => { seen.push(payload); },
    }));
    expect(seen).toEqual([request]);
    expect(reply).toEqual({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', id: 'oc-1', ok: true });
  });

  test('rejects a non-http url', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'open-url',
      id: 'oc-2',
      payload: { url: 'file:///etc/passwd' },
    }, effects());
    expect(reply?.type).toBe('result');
    expect(reply && reply.type === 'result' && reply.ok).toBe(false);
  });

  test('passes an app scheme URL on and still refuses a reserved scheme', async () => {
    const opened: string[] = [];
    const open = (id: string, url: string) => answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'open-url', id, payload: { url },
    }, effects({ openUrl: async (target) => { opened.push(target); return true; } }));
    expect(await open('oc-a', 'slack://channel?team=T1&id=C1')).toMatchObject({ ok: true });
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'intent://x#Intent;end']) {
      expect(await open('oc-b', url)).toMatchObject({ ok: false });
    }
    expect(opened).toEqual(['slack://channel?team=T1&id=C1']);
  });

  test('rejects an unknown surface', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'open-surface',
      id: 'oc-3',
      payload: { surfaceId: 'not-a-surface' },
    }, effects());
    expect(reply?.type).toBe('result');
    expect(reply && reply.type === 'result' && reply.ok).toBe(false);
  });

  test('a surface that did not open is a failed result with its code', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'open-surface',
      id: 'oc-3b',
      payload: { surfaceId: 'git' },
    }, effects({ openSurface: () => ({ ok: false, code: 'NO_DIRECTORY', message: 'No chat or project is open.' }) }));
    expect(reply).toMatchObject({ type: 'result', id: 'oc-3b', ok: false, code: 'NO_DIRECTORY' });
  });

  test('a walkthrough request reaches the pane with its base and answers with its outcome', async () => {
    const message: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'open-walkthrough', id: 'wt-1', payload: { base: 'main' } };
    const seen: string[] = [];
    expect(await answerGuestMessage(message, effects({ openWalkthrough: async (base) => { seen.push(base); return { ok: true }; } })))
      .toMatchObject({ type: 'result', id: 'wt-1', ok: true });
    expect(seen).toEqual(['main']);
    expect(await answerGuestMessage(message, effects({ openWalkthrough: async () => ({ ok: false, code: 'NOT_FOUND', message: 'No such base.' }) })))
      .toMatchObject({ type: 'result', id: 'wt-1', ok: false, code: 'NOT_FOUND', error: 'No such base.' });
  });

  test('a block answer reaches the block, and a refusal tells the frame why', async () => {
    const message: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'block-answer', id: 'answer-1', payload: { text: 'Explain' } };
    const seen: string[] = [];
    const sent = await answerGuestMessage(message, effects({ answerBlock: async (text) => { seen.push(text); } }));
    expect(seen).toEqual(['Explain']);
    expect(sent).toMatchObject({ type: 'result', id: 'answer-1', ok: true });
    const refused = await answerGuestMessage(message, effects({ answerBlock: async () => { throw new Error('answerBlock works only from a click.'); } }));
    expect(refused).toMatchObject({ ok: false, error: 'answerBlock works only from a click.', code: 'HOST_REJECTED' });
  });

  test('writes clipboard text', async () => {
    const seen: string[] = [];
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'clipboard-write',
      id: 'oc-4',
      payload: { text: '/repo' },
    }, effects({
      writeClipboard: async (text) => {
        seen.push(text);
        return true;
      },
    }));
    expect(seen).toEqual(['/repo']);
    expect(reply && reply.type === 'result' && reply.ok).toBe(true);
  });

  test('rejects a failed clipboard write', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'clipboard-write',
      id: 'oc-5',
      payload: { text: '/repo' },
    }, effects({
      writeClipboard: async () => false,
    }));
    expect(reply && reply.type === 'result' && reply.ok).toBe(false);
  });

  test('forwards notify calls and maps delivery status and host errors', async () => {
    const delivered = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'notify',
      id: 'oc-n1',
      payload: { title: 'Reset in 24h', body: '12% left', tag: 'codex-reset' },
    }, effects({
      notify: async () => ({ ok: true, result: { delivered: true } }),
    }));
    expect(delivered).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-n1',
      ok: true,
      payload: { delivered: true },
    });

    const limited = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'notify',
      id: 'oc-n2',
      payload: { title: 'Too fast' },
    }, effects({
      notify: async () => ({ ok: false, code: 'TOO_MANY_NOTIFICATIONS', message: 'Slow down.' }),
    }));
    expect(limited).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-n2',
      ok: false,
      code: 'TOO_MANY_NOTIFICATIONS',
      error: 'Slow down.',
    });
  });

  test('composes with append when the guest omits mode', async () => {
    const seen: Array<{ text: string; mode: 'replace' | 'append' }> = [];
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'compose',
      id: 'oc-6',
      payload: { text: 'Ask about the diff' },
    }, effects({
      compose: (text, mode) => {
        seen.push({ text, mode });
      },
    }));
    expect(seen).toEqual([{ text: 'Ask about the diff', mode: 'append' }]);
    expect(reply && reply.type === 'result' && reply.ok).toBe(true);
  });

  test('attaches an http issue and rejects a file url', async () => {
    const seen: string[] = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: {
        providerId: 'hello',
        id: 'HELLO-1',
        title: 'Sample ticket',
        url: 'https://example.com/HELLO-1',
      },
    }, effects({
      attach: (issue) => {
        seen.push(issue.id);
      },
    }));
    expect(seen).toEqual(['HELLO-1']);
    expect(ok && ok.type === 'result' && ok.ok).toBe(true);

    const pulls: Array<{ kind?: string; author?: string }> = [];
    const pull = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7b',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
        kind: 'pull',
        author: 'ada',
        branches: { head: 'feature', base: 'main' },
      },
    }, effects({
      attach: (issue) => {
        pulls.push({ kind: issue.kind, author: issue.author });
      },
    }));
    expect(pulls).toEqual([{ kind: 'pull', author: 'ada' }]);
    expect(pull && pull.type === 'result' && pull.ok).toBe(true);

    const bad = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-8',
      payload: {
        providerId: 'hello',
        id: 'HELLO-1',
        title: 'Sample ticket',
        url: 'file:///tmp/secret',
      },
    }, effects());
    expect(bad && bad.type === 'result' && bad.ok).toBe(false);

    const script = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-8b',
      payload: {
        providerId: 'hello',
        id: 'HELLO-1',
        title: 'Sample ticket',
        url: 'javascript:alert(1)',
      },
    }, effects());
    expect(script && script.type === 'result' && script.ok).toBe(false);
  });

  test('attaches an obsidian:// deep link', async () => {
    const seen: string[] = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7c',
      payload: {
        providerId: 'tasknotes',
        id: 'note-1',
        title: 'Meeting note',
        url: 'obsidian://open?vault=V&file=P',
      },
    }, effects({
      attach: (issue) => {
        seen.push(issue.url);
      },
    }));
    expect(seen).toEqual(['obsidian://open?vault=V&file=P']);
    expect(ok && ok.type === 'result' && ok.ok).toBe(true);
  });

  test('starts a session and rejects a file url', async () => {
    const seen: Array<Pick<StartSessionRequest, 'id' | 'worktree'>> = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'start-session',
      id: 'oc-12',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
        kind: 'pull',
        worktree: true,
      },
    }, effects({
      startSession: async (request) => {
        seen.push({ id: request.id, worktree: request.worktree });
        return { sessionId: 'ses-9', sent: 'sent' };
      },
    }));
    expect(seen).toEqual([{ id: '!12', worktree: true }]);
    expect(ok).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-12',
      ok: true,
      payload: { sessionId: 'ses-9', sent: 'sent' },
    });

    const bad = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'start-session',
      id: 'oc-13',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'file:///tmp/secret',
      },
    }, effects());
    expect(bad && bad.type === 'result' && bad.ok).toBe(false);
  });

  test('starts a session from an obsidian:// deep link', async () => {
    const seen: string[] = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'start-session',
      id: 'oc-13b',
      payload: {
        providerId: 'tasknotes',
        id: 'note-1',
        title: 'Meeting note',
        url: 'obsidian://open?vault=V&file=P',
      },
    }, effects({
      startSession: async (request) => {
        seen.push(request.url);
        return { sessionId: 'ses-9', sent: 'skipped' };
      },
    }));
    expect(seen).toEqual(['obsidian://open?vault=V&file=P']);
    expect(ok).toMatchObject({ type: 'result', id: 'oc-13b', ok: true });
  });

  test('prompts and forwards a busy refusal', async () => {
    const seen: Array<{ text: string; send?: boolean }> = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'prompt',
      id: 'oc-14',
      payload: { text: 'Fix the login', send: true },
    }, effects({
      prompt: async (request) => {
        seen.push(request);
        return { ok: true, result: { sent: 'sent' } };
      },
    }));
    expect(seen).toEqual([{ text: 'Fix the login', send: true }]);
    expect(ok).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-14',
      ok: true,
      payload: { sent: 'sent' },
    });

    const busy = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'prompt',
      id: 'oc-15',
      payload: { text: 'Wait', send: true },
    }, effects({
      prompt: async () => ({ ok: false, code: 'SESSION_BUSY', message: 'Session is busy.' }),
    }));
    expect(busy).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-15',
      ok: false,
      error: 'Session is busy.',
      code: 'SESSION_BUSY',
    });
  });

  test('links the current session and rejects a file url', async () => {
    const seen: string[] = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-link',
      id: 'oc-16',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      },
    }, effects({
      sessionLink: async (issue) => {
        seen.push(issue.id);
      },
    }));
    expect(seen).toEqual(['!12']);
    expect(ok && ok.type === 'result' && ok.ok).toBe(true);

    const missing = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-link',
      id: 'oc-17',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      },
    }, effects({
      sessionLink: async () => { throw new HostRequestError('NO_SESSION', 'No open session.'); },
    }));
    expect(missing).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-17',
      ok: false,
      error: 'No open session.',
      code: 'NO_SESSION',
    });

    const bad = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-link',
      id: 'oc-18',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'file:///tmp/secret',
      },
    }, effects());
    expect(bad && bad.type === 'result' && bad.ok).toBe(false);
  });

  test('links the current session from an obsidian:// deep link', async () => {
    const seen: string[] = [];
    const ok = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-link',
      id: 'oc-18b',
      payload: {
        providerId: 'tasknotes',
        id: 'note-1',
        title: 'Meeting note',
        url: 'obsidian://open?vault=V&file=P',
      },
    }, effects({
      sessionLink: async (issue) => {
        seen.push(issue.url);
      },
    }));
    expect(seen).toEqual(['obsidian://open?vault=V&file=P']);
    expect(ok && ok.type === 'result' && ok.ok).toBe(true);
  });

  test('unlinks an obsidian:// deep link and refuses a file url', async () => {
    const seen: string[] = [];
    const unlink = (id: string, url: string) => answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-unlink',
      id,
      payload: { url },
    }, effects({
      sessionUnlink: async (request) => {
        seen.push(request.url);
      },
    }));
    const ok = await unlink('oc-18c', 'obsidian://open?vault=V&file=P');
    expect(ok && ok.type === 'result' && ok.ok).toBe(true);
    const bad = await unlink('oc-18d', 'file:///etc/passwd');
    expect(bad && bad.type === 'result' && bad.ok).toBe(false);
    expect(seen).toEqual(['obsidian://open?vault=V&file=P']);
  });

  test('closes the host chrome', async () => {
    let closed = 0;
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'close',
      id: 'oc-9',
    }, effects({
      close: () => {
        closed += 1;
      },
    }));
    expect(closed).toBe(1);
    expect(reply && reply.type === 'result' && reply.ok).toBe(true);
  });

  test('starts oauth and answers ok', async () => {
    let started = 0;
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'oauth-start',
      id: 'oc-10',
    }, effects({
      oauthStart: async () => {
        started += 1;
        return true;
      },
    }));
    expect(started).toBe(1);
    expect(reply && reply.type === 'result' && reply.ok).toBe(true);
  });

  test('returns a request payload without a token', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'request',
      id: 'oc-11',
      payload: { method: 'GET', path: '/api/v2/user' },
    }, effects({
      request: async () => ({ ok: true, result: { status: 200, body: '{"user":{"username":"ada"}}' } }),
    }));
    expect(reply).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-11',
      ok: true,
      payload: { status: 200, body: '{"user":{"username":"ada"}}' },
    });
    expect(JSON.stringify(reply)).not.toContain('Bearer');
  });

  test('forwards a disconnected request code', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'request',
      id: 'oc-11',
      payload: { method: 'GET', path: '/api/v2/user' },
    }, effects({
      request: async () => ({ ok: false, code: 'DISCONNECTED', message: 'Not connected.' }),
    }));
    expect(reply).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-11',
      ok: false,
      error: 'Not connected.',
      code: 'DISCONNECTED',
    });
  });

  test('proxies serviceRequest and serviceStatus', async () => {
    const service = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'service-request',
      id: 'oc-12',
      payload: { method: 'GET', path: '/containers' },
    }, effects({
      serviceRequest: async () => ({ ok: true, result: { status: 200, body: '[]' } }),
    }));
    expect(service).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-12',
      ok: true,
      payload: { status: 200, body: '[]' },
    });

    const status = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'service-status',
      id: 'oc-13',
    }, effects({
      serviceStatus: async () => ({ ok: true, result: { status: 'ready' } }),
    }));
    expect(status).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-13',
      ok: true,
      payload: { status: 'ready' },
    });
  });

  test('routes the four file messages to one effect and forwards its answer', async () => {
    const seen: GuestFileRequest[] = [];
    const file = async (request: GuestFileRequest): Promise<GuestFileProxyResult> => {
      seen.push(request);
      if (request.op === 'read') return { ok: true, result: { content: '# hi' } };
      if (request.op === 'write') return { ok: true, result: { written: true } };
      if (request.op === 'list') return { ok: true, result: { entries: [{ name: 'a', kind: 'file' }] } };
      return { ok: false, code: 'NO_DIRECTORY', message: 'No project is open.' };
    };
    const base = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 } as const;
    const read = await answerGuestMessage({ ...base, type: 'file-read', id: 'oc-20', payload: { path: 'README.md' } }, effects({ file }));
    expect(read).toMatchObject({ id: 'oc-20', ok: true, payload: { content: '# hi' } });
    const write = await answerGuestMessage({ ...base, type: 'file-write', id: 'oc-21', payload: { path: 'a.txt', content: 'x' } }, effects({ file }));
    expect(write).toMatchObject({ id: 'oc-21', ok: true, payload: { written: true } });
    const list = await answerGuestMessage({ ...base, type: 'file-list', id: 'oc-22', payload: { path: '.' } }, effects({ file }));
    expect(list).toMatchObject({ id: 'oc-22', ok: true, payload: { entries: [{ name: 'a', kind: 'file' }] } });
    const stat = await answerGuestMessage({ ...base, type: 'file-stat', id: 'oc-23', payload: { path: 'b' } }, effects({ file }));
    expect(stat).toMatchObject({ id: 'oc-23', ok: false, code: 'NO_DIRECTORY', error: 'No project is open.' });
    expect(seen).toEqual([
      { op: 'read', path: 'README.md' },
      { op: 'write', path: 'a.txt', content: 'x' },
      { op: 'list', path: '.' },
      { op: 'stat', path: 'b' },
    ]);
  });

  test('routes generate to the effect and forwards its refusal code', async () => {
    const seen: Array<{ prompt: string; system?: string; maxOutputTokens?: number }> = [];
    const generate = async (request: { prompt: string; system?: string; maxOutputTokens?: number }): Promise<GuestGenerateProxyResult> => {
      seen.push(request);
      if (request.prompt === 'fail') return { ok: false, code: 'NO_MODEL', message: 'No Small Model.' };
      return { ok: true, result: { text: 'Done.' } };
    };
    const base = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 } as const;
    const ok = await answerGuestMessage({ ...base, type: 'generate', id: 'oc-40', payload: { prompt: 'Summarize', system: 'Brief', maxOutputTokens: 50 } }, effects({ generate }));
    expect(ok).toMatchObject({ id: 'oc-40', ok: true, payload: { text: 'Done.' } });
    const refused = await answerGuestMessage({ ...base, type: 'generate', id: 'oc-41', payload: { prompt: 'fail' } }, effects({ generate }));
    expect(refused).toMatchObject({ id: 'oc-41', ok: false, code: 'NO_MODEL', error: 'No Small Model.' });
    expect(seen).toEqual([{ prompt: 'Summarize', system: 'Brief', maxOutputTokens: 50 }, { prompt: 'fail' }]);
  });

  test('forwards NO_SERVICE from serviceRequest', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'service-request',
      id: 'oc-14',
      payload: { method: 'GET', path: '/containers' },
    }, effects({
      serviceRequest: async () => ({
        ok: false,
        code: 'NO_SERVICE',
        message: 'Allow this extension\'s local service in Settings → Extensions.',
      }),
    }));
    expect(reply).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-14',
      ok: false,
      error: 'Allow this extension\'s local service in Settings → Extensions.',
      code: 'NO_SERVICE',
    });
  });

  test('routes shells calls and turns failures into coded results', async () => {
    const calls: string[] = [];
    const stopMessage: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'shell-stop', id: 'oc-9', payload: { shellId: 'sh_1' } };
    const refused = await answerGuestMessage(stopMessage, effects({ shellStop: async () => { throw new HostRequestError('NOT_GRANTED', 'Not allowed'); } }));
    expect(refused).toMatchObject({ ok: false, code: 'NOT_GRANTED' });
    const allowed = await answerGuestMessage(stopMessage, effects({ shellStop: async ({ shellId }) => { calls.push(shellId); return { stopped: true }; } }));
    expect(allowed).toMatchObject({ ok: true, payload: { stopped: true } });
    expect(calls).toEqual(['sh_1']);

    const subscribeMessage: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'shells-subscribe', id: 'oc-10', payload: { subscriptionId: 's1', scope: { kind: 'session', sessionId: 'ses_1' } } };
    let subscribed = '';
    await answerGuestMessage(subscribeMessage, effects({ shellsSubscribe: ({ subscriptionId }) => { subscribed = subscriptionId; } }));
    expect(subscribed).toBe('s1');
    let routedScope = '';
    await answerGuestMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'shells-subscribe', id: 'oc-10b', payload: { subscriptionId: 's2', scope: { kind: 'project', projectId: 'path_/repo' } } }, effects({ shellsSubscribe: (subscription) => { routedScope = subscription.scope.kind; } }));
    expect(routedScope).toBe('project');
    const refusedSubscribe = await answerGuestMessage(subscribeMessage, effects({ shellsSubscribe: () => { throw new HostRequestError('NOT_FOUND', 'Project is not registered.'); } }));
    expect(refusedSubscribe).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    let unsubscribed = '';
    await answerGuestMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'shells-unsubscribe', id: 'oc-11', payload: { subscriptionId: 's1' } }, effects({ shellsUnsubscribe: (id) => { unsubscribed = id; } }));
    expect(unsubscribed).toBe('s1');

    const outputMessage: GuestMessage = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'shell-output', id: 'oc-12', payload: { shellId: 'sh_1', cursor: 4 } };
    const output = await answerGuestMessage(outputMessage, effects({ shellOutput: async ({ shellId, cursor }) => ({ output: `${shellId}:${cursor}`, cursor: 6, skipped: false }) }));
    expect(output).toMatchObject({ ok: true, payload: { output: 'sh_1:4', cursor: 6 } });
    const missingOutput = await answerGuestMessage(outputMessage, effects({ shellOutput: async () => { throw new HostRequestError('NOT_FOUND', 'That shell is not running.'); } }));
    expect(missingOutput).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const missingStop = await answerGuestMessage(stopMessage, effects({ shellStop: async () => { throw new HostRequestError('NOT_FOUND', 'That shell is not running.'); } }));
    expect(missingStop).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('toGuestSessionSnapshot', () => {
  test('uses the title when present and falls back to the id', () => {
    expect(toGuestSessionSnapshot({ id: 'ses-1', title: 'Hello' })).toEqual({
      id: 'ses-1',
      title: 'Hello',
      busy: false,
    });
    expect(toGuestSessionSnapshot({
      id: 'ses-1',
      title: '  ',
      busy: true,
      model: 'anthropic/claude',
      agent: 'build',
    })).toEqual({
      id: 'ses-1',
      title: 'ses-1',
      busy: true,
      model: 'anthropic/claude',
      agent: 'build',
    });
    expect(toGuestSessionSnapshot(null)).toBeNull();
  });

  test('joins provider and model id', () => {
    expect(guestSessionModelId({ providerID: 'anthropic', id: 'claude' })).toBe('anthropic/claude');
    expect(guestSessionModelId({ providerID: '  ', id: 'claude' })).toBe(undefined);
    expect(guestSessionModelId(undefined)).toBe(undefined);
  });
});

describe('guestSessionLifecyclePhase', () => {
  test('maps live status and treats unknown as failure', () => {
    expect(guestSessionLifecyclePhase({ type: 'busy' })).toBe('started');
    expect(guestSessionLifecyclePhase({ type: 'retry' })).toBe('started');
    expect(guestSessionLifecyclePhase({ type: 'idle' })).toBe('completed');
    expect(guestSessionLifecyclePhase({ type: 'error' })).toBe('failure');
    expect(guestSessionLifecyclePhase({})).toBeNull();
    expect(guestSessionLifecyclePhase(null)).toBeNull();
  });
});

describe('badge and resolve-result', () => {
  test('routes popover lifecycle requests through the owning pane', async () => {
    const seen: string[] = [];
    const base = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 } as const;
    const open = await answerGuestMessage({ ...base, type: 'popover-open', id: 'popover-call', payload: {
      id: 'preview-1', anchor: { x: 10, y: 10, width: 20, height: 20 }, width: 160, height: 48, data: null,
    } }, effects({ openPopover: (request) => { seen.push(`open:${request.id}`); } }));
    const active = await answerGuestMessage({ ...base, type: 'popover-anchor', id: 'popover-active', payload: { id: 'preview-1', active: false } }, effects({ setPopoverAnchorActive: (id, value) => { seen.push(`active:${id}:${value}`); } }));
    const close = await answerGuestMessage({ ...base, type: 'popover-close', id: 'popover-close', payload: { id: 'preview-1', reason: 'escape' } }, effects({ closePopover: (id, reason) => { seen.push(`close:${id}:${reason}`); } }));
    expect(seen).toEqual(['open:preview-1', 'active:preview-1:false', 'close:preview-1:escape']);
    expect(open).toMatchObject({ ok: true });
    expect(active).toMatchObject({ ok: true });
    expect(close).toMatchObject({ ok: true });
  });

  test('refuses popovers when the mounted owner has no overlay handler', async () => {
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'popover-open', id: 'popover-call', payload: {
        id: 'preview-1', anchor: { x: 10, y: 10, width: 20, height: 20 }, width: 160, height: 48, data: null,
      },
    }, { ...effects(), openPopover: undefined });
    expect(reply).toMatchObject({ type: 'result', ok: false, code: 'UNSUPPORTED' });
  });

  test('badge sets the count and answers ok', async () => {
    const seen: Array<number | null> = [];
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'badge',
      id: 'oc-9',
      payload: { count: 4 },
    }, effects({ setBadge: (count) => { seen.push(count); } }));
    expect(seen).toEqual([4]);
    expect(reply).toMatchObject({ type: 'result', id: 'oc-9', ok: true });
  });

  test('resize hands the height to the pane and answers ok', async () => {
    const seen: number[] = [];
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'resize',
      id: 'oc-10',
      payload: { height: 180 },
    }, effects({ resize: (height) => { seen.push(height); } }));
    expect(seen).toEqual([180]);
    expect(reply).toMatchObject({ type: 'result', id: 'oc-10', ok: true });
  });

  test('resolve-result hands the payload to the pane and sends nothing back', async () => {
    const seen: Array<[string, ResolveResultPayload]> = [];
    const reply = await answerGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'resolve-result',
      id: 'resolve-1',
      payload: { item: null },
    }, effects({ resolveResult: (id, payload) => { seen.push([id, payload]); } }));
    expect(seen).toEqual([['resolve-1', { item: null }]]);
    expect(reply).toBeNull();
  });
});
