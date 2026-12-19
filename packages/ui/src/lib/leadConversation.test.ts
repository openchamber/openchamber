import { describe, expect, test } from 'bun:test';

import type { CompactionMessage, Message, Part } from './opencode/model';
import { leadConversation } from './leadConversation';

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
