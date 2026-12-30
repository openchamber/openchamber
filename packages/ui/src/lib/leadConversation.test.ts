import { describe, expect, test } from 'bun:test';

import type { CompactionMessage, Message, Part, ToolPart } from './opencode/model';
import { leadConversation, withLeadStream } from './leadConversation';
import { compareLeadStream } from '@/components/chat/column/leadStream';
import { getShownPages } from '@/components/chat/lib/turns/liveActivity';

type Entry = { info: Message; parts: Part[] };

const entry = (info: Message, parts: Part[] = []): Entry => ({ info, parts });
const assistant = (id: string, created: number, parts: Part[] = []): Entry => entry({
  id, sessionID: 'synthetic-session', role: 'assistant', agent: 'lead', providerID: 'fixture', modelID: 'fixture',
  finish: 'stop', time: { created, completed: created + 1 },
}, parts);
const text = (messageID: string, value: string): Part => ({
  id: `${messageID}:text:0`, sessionID: 'synthetic-session', messageID, type: 'text', text: value,
});

describe('lead conversation projection', () => {
  test('shows a background secret prompt in Chat only while it waits, including inside a script', () => {
    const wake = entry({ id: 'wake', sessionID: 'synthetic-session', role: 'synthetic', time: { created: 1 },
      text: 'done', metadata: { source: 'openchamber-session' } });
    const input = { action: 'secret.run', parameters: { program: 'deploy', reason: 'Preview',
      inputs: [{ env: 'PASSWORD', label: 'Password' }] } };
    const secret: ToolPart = { type: 'tool', id: 'secret', tool: 'openchamber_secret', callID: 'ask',
      sessionID: 'synthetic-session', messageID: 'step', state: { status: 'running', input, time: { start: 2 } } };
    const script: ToolPart = { ...secret, tool: 'execute', id: 'script', callID: 'outer',
      state: { status: 'running', input: {}, time: { start: 2 }, metadata: { toolCalls: [
        { tool: 'search', status: 'completed' },
        { tool: secret.tool, input, status: 'running', metadata: { openchamberCallID: 'ask' } },
      ] } } };
    const same = compareLeadStream('step', true);
    for (const part of [secret, script]) {
      const privateParts = [text('step', 'internal')];
      const parts = [...privateParts, part];
      const step = assistant('step', 2, parts);
      const chat = leadConversation([wake, step], undefined, undefined, 'step');
      const visible = chat.messages.flatMap((message) => message.parts);
      expect(visible.map((card) => card.type === 'tool' && [card.tool, card.callID, card.messageID]))
        .toEqual([[secret.tool, 'ask', 'step']]);
      expect(getShownPages(chat.messages)).toHaveLength(1);
      const before = { step: privateParts };
      const waiting = { step: parts };
      const done = { step: [{ ...part, state: { status: 'completed', input, output: '', time: { start: 2, end: 3 } } } satisfies ToolPart] };
      expect(same(before, waiting, before)).toBe(false);
      expect(same(waiting, done, waiting)).toBe(false);
      expect(withLeadStream(chat, done.step).messages).toEqual([]);
      expect(withLeadStream(leadConversation([wake, assistant('step', 2)], undefined, undefined, 'step'), parts).messages).toEqual(chat.messages);
    }
  });

  test('keeps ordered compaction notices without exposing unpublished background replies', () => {
    const human = entry({ id: 'human', sessionID: 'synthetic-session', role: 'user', time: { created: 1 } });
    const direct = assistant('direct', 2, [text('direct', 'Visible direct reply')]);
    const running: Entry = entry({
      id: 'running', sessionID: 'synthetic-session', role: 'compaction', time: { created: 4 },
      status: 'running', reason: 'auto', summary: 'Synthetic summary in progress',
      model: { providerID: 'fixture', id: 'summary-model' },
    } satisfies CompactionMessage);
    const background = entry({
      id: 'background', sessionID: 'synthetic-session', role: 'synthetic', time: { created: 5 },
      text: 'Synthetic background report', metadata: { source: 'openchamber-session' },
    });
    const unpublished = assistant('unpublished', 6, [text('unpublished', 'Private background reply')]);
    const completed: Entry = entry({
      id: 'completed', sessionID: 'synthetic-session', role: 'compaction', time: { created: 8 },
      status: 'completed', reason: 'manual', summary: 'Synthetic completed summary',
      model: { providerID: 'fixture', id: 'summary-model' },
    } satisfies CompactionMessage);
    const published = assistant('published', 9, [text('published', 'Published background reply')]);
    const failed: Entry = entry({
      id: 'failed', sessionID: 'synthetic-session', role: 'compaction', time: { created: 11 },
      status: 'failed', reason: 'auto', summary: '',
      error: { type: 'aborted', message: 'Synthetic failure' },
    } satisfies CompactionMessage);

    const projection = leadConversation(
      [human, direct, running, background, unpublished, completed, published, failed],
      { published: true },
    );

    expect(projection.messages.map(({ info }) => info.id)).toEqual([
      'human', 'direct', 'running', 'completed', 'published:published', 'published', 'failed',
    ]);
    expect(projection.messages).not.toContain(unpublished);
    const compactions = projection.messages.filter(
      (item): item is { info: CompactionMessage; parts: Part[] } => item.info.role === 'compaction',
    );
    expect(compactions).toEqual([running, completed, failed]);
    expect(compactions.map(({ info }) => ({
      status: info.status, reason: info.reason, summary: info.summary, model: info.model, error: info.error,
    }))).toEqual([
      {
        status: 'running', reason: 'auto', summary: 'Synthetic summary in progress',
        model: { providerID: 'fixture', id: 'summary-model' }, error: undefined,
      },
      {
        status: 'completed', reason: 'manual', summary: 'Synthetic completed summary',
        model: { providerID: 'fixture', id: 'summary-model' }, error: undefined,
      },
      {
        status: 'failed', reason: 'auto', summary: '', model: undefined,
        error: { type: 'aborted', message: 'Synthetic failure' },
      },
    ]);
  });
});
