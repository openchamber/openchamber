import { describe, expect, it, mock } from 'bun:test';
import { createDdExecution, isTerminalAssistantFinish } from './execution.js';

describe('isTerminalAssistantFinish', () => {
  it('does not treat an intermediate tool call as the end of the turn', () => {
    expect(isTerminalAssistantFinish('tool-calls')).toBe(false);
  });

  it('treats stop and other terminal finishes as the end of the turn', () => {
    expect(isTerminalAssistantFinish('stop')).toBe(true);
    expect(isTerminalAssistantFinish('error')).toBe(true);
    expect(isTerminalAssistantFinish('length')).toBe(true);
    expect(isTerminalAssistantFinish('content-filter')).toBe(true);
  });

  it('ignores missing finishes', () => {
    expect(isTerminalAssistantFinish('')).toBe(false);
    expect(isTerminalAssistantFinish(undefined)).toBe(false);
  });
});

const assistant = (id, finish, text, created) => ({
  info: { id, role: 'assistant', finish, time: { created } },
  parts: text ? [{ type: 'text', text }] : [],
});

describe('sessionModel', () => {
  it('reads the model from the latest message that carries one', async () => {
    const opencode = {
      listMessages: mock(async () => [
        { info: { role: 'assistant', providerID: 'p', modelID: 'older' } },
        { info: { role: 'user', model: { providerID: 'p', modelID: 'current' } } },
      ]),
    };
    const execution = createDdExecution({ opencode, logger: { warn: () => {} } });
    expect(await execution.sessionModel('ses_1', '/tmp')).toBe('p/current');
  });

  it('falls back to assistant model fields and returns empty when absent', async () => {
    const withAssistant = createDdExecution({
      opencode: { listMessages: mock(async () => [{ info: { role: 'assistant', providerID: 'p', modelID: 'a1' } }]) },
      logger: { warn: () => {} },
    });
    expect(await withAssistant.sessionModel('ses_1', '/tmp')).toBe('p/a1');

    const empty = createDdExecution({
      opencode: { listMessages: mock(async () => [{ info: { role: 'assistant' } }]) },
      logger: { warn: () => {} },
    });
    expect(await empty.sessionModel('ses_1', '/tmp')).toBe('');
  });
});

describe('runTask', () => {
  it('waits past intermediate tool-call turns and reports the final answer', async () => {
    const now = Date.now();
    const baseline = [assistant('a0', 'stop', 'older turn', now - 60000)];
    const afterToolCall = [
      ...baseline,
      assistant('a1', 'tool-calls', 'working on it', now),
    ];
    const final = [
      ...baseline,
      assistant('a1', 'tool-calls', 'working on it', now),
      assistant('a2', 'stop', '# 执行报告\n完成并推送', now + 1000),
    ];

    let reads = 0;
    const opencode = {
      listMessages: mock(async () => {
        reads += 1;
        if (reads === 1) return baseline;
        if (reads === 2) return afterToolCall;
        return final;
      }),
      promptAsync: mock(async () => ({ ok: true })),
      abortSession: mock(async () => ({ ok: true })),
    };

    const execution = createDdExecution({ opencode, logger: { warn: () => {} } });
    const result = await execution.runTask({ sessionId: 'ses_1', directory: '/tmp', text: 'go' });

    expect(result.ok).toBe(true);
    expect(result.finish).toBe('stop');
    expect(result.finalText).toContain('执行报告');
    expect(reads).toBeGreaterThanOrEqual(3);
  }, 20000);

  it('detects the new turn even when the message window is saturated', async () => {
    const now = Date.now();
    const user = (id, created) => ({ info: { id, role: 'user', time: { created } }, parts: [] });
    const baseline = [
      ...Array.from({ length: 25 }, (_, i) => assistant(`old_a${i}`, 'stop', 'old', now - 100000 + i)),
      ...Array.from({ length: 25 }, (_, i) => user(`old_u${i}`, now - 90000 + i)),
    ];
    const dropped = new Set(['old_a0', 'old_a1', 'old_u0']);
    // Same assistant count as baseline (25), so a length-based check would miss it.
    const final = [
      ...baseline.filter((message) => !dropped.has(message.info.id)),
      user('new_u', now),
      assistant('new_tool', 'tool-calls', 'working', now + 1),
      assistant('new_final', 'stop', '# 执行报告\n窗口饱和也返回', now + 2),
    ];
    const assistantCount = (list) => list.filter((m) => m.info.role === 'assistant').length;
    expect(assistantCount(final)).toBe(assistantCount(baseline));

    const opencode = {
      listMessages: mock(async () => final),
      promptAsync: mock(async () => ({ ok: true })),
      abortSession: mock(async () => ({ ok: true })),
    };
    opencode.listMessages.mockImplementationOnce(async () => baseline);

    const execution = createDdExecution({ opencode, logger: { warn: () => {} } });
    const result = await execution.runTask({ sessionId: 'ses_1', directory: '/tmp', text: 'go' });

    expect(result.ok).toBe(true);
    expect(result.finalText).toContain('窗口饱和也返回');
  }, 20000);
});
