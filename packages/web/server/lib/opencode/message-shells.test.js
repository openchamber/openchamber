import { describe, expect, test } from 'bun:test';

import { CONTENT_SHELL_METADATA_KEY, coldHistoryContinuation, parsePartShellsHeader, readMessageShellPage, shellMessagePage } from './message-shells.js';

const tool = (name, state, extra = {}) => ({
  type: 'tool',
  id: `call_${name}`,
  name,
  time: { created: 1, ran: 2, completed: 3 },
  state,
  ...extra,
});

const completed = (overrides = {}) => ({
  status: 'completed',
  input: { command: 'ls -la', path: '/repo' },
  content: [{ type: 'text', text: 'line one\n' }, { type: 'text', text: 'line two' }],
  metadata: { exit: 0, output: 'line one\nline two', files: [{ file: 'a.ts', additions: 2, deletions: 1 }] },
  ...overrides,
});

const page = (content, message = {}) => ({
  data: [{ id: 'msg_1', type: 'assistant', time: { created: 1 }, content, ...message }],
  cursor: { next: 'c1' },
});

describe('parsePartShellsHeader', () => {
  test('reads the version and the tools kept whole', () => {
    expect(parsePartShellsHeader('v1')).toEqual(new Set());
    expect(parsePartShellsHeader('v1, shell ,edit')).toEqual(new Set(['shell', 'edit']));
  });

  test('ignores a missing header and unknown versions', () => {
    expect(parsePartShellsHeader(undefined)).toBeNull();
    expect(parsePartShellsHeader('v2,shell')).toBeNull();
    expect(parsePartShellsHeader('shell')).toBeNull();
  });
});

describe('shellMessagePage', () => {
  test('reads a second upstream page only when the cold turn boundary needs it', async () => {
    const options = parsePartShellsHeader('v1,cold-window');
    const path = '/api/session/s/message?order=desc&limit=200';
    for (const spacing of [2, 12]) {
      const data = Array.from({ length: 200 }, (_, index) => ({
        id: `msg_${200 - index}`,
        type: index % spacing === 0 ? 'user' : index === 109 ? 'synthetic' : 'assistant',
      }));
      const requests = [];
      const query = { limit: '200', order: 'desc' };
      const result = await readMessageShellPage(path, options, query, async (url) => {
        const params = new URL(url, 'http://localhost').searchParams;
        const cursor = params.get('cursor');
        requests.push([params.get('limit'), params.get('order'), cursor]);
        return {
          upstream: new Response(),
          payload: cursor
            ? { data: data.slice(101), cursor: { next: 'after-200' } }
            : { data: data.slice(0, 101), cursor: { next: 'after-101' } },
        };
      });
      const response = shellMessagePage(result.payload, options, query);
      expect(response.openchamberColdWindow).toBe(true);
      if (spacing === 2) {
        expect(requests).toEqual([['101', 'desc', null]]);
        expect(JSON.parse(Buffer.from(response.cursor.next, 'base64url').toString()).id).toBe('msg_101');
        expect(response.data).toEqual(data.slice(0, 100));
      } else {
        expect(requests).toEqual([['101', 'desc', null], ['99', null, 'after-101']]);
        expect(response.data).toEqual(data.slice(0, 110));
        expect(JSON.parse(Buffer.from(response.cursor.next, 'base64url').toString()).id).toBe('msg_91');
      }
    }
  });

  test('discards the first page if a revert leaves its continuation empty', async () => {
    const options = parsePartShellsHeader('v1,cold-window');
    const path = '/api/session/s/message?limit=200';
    const stale = Array.from({ length: 101 }, (_, index) => ({ id: `msg_${201 - index}`, type: 'assistant' }));
    const current = [{ id: 'msg_99', type: 'user' }];
    const result = await readMessageShellPage(path, options, { limit: '200' }, async (url) => ({
      upstream: new Response(),
      payload: url.includes('cursor=')
        ? { data: [], cursor: {} }
        : url === path
          ? { data: current, cursor: {} }
          : { data: stale, cursor: { next: 'deleted-anchor' } },
    }));
    expect(result.payload.data).toEqual(current);
  });

  test('sends only the cold window and resumes before its oldest message', () => {
    const data = Array.from({ length: 200 }, (_, index) => ({
      id: `msg_${200 - index}`,
      type: index % 12 === 0 ? 'user' : index === 109 ? 'synthetic' : 'assistant',
    }));
    const initial = { data, cursor: { next: 'upstream' } };
    expect(coldHistoryContinuation({ ...initial, data: data.slice(0, 101) })).toBe('upstream');
    const shortTurns = data.slice(0, 101).map((message, index) => ({ ...message, type: index % 2 === 0 ? 'user' : 'assistant' }));
    expect(coldHistoryContinuation({ ...initial, data: shortTurns })).toBeUndefined();
    const edge = shortTurns.map((message, index) => ({ ...message, type: index < 18 ? message.type : index === 100 ? 'user' : 'assistant' }));
    expect(coldHistoryContinuation({ ...initial, data: edge })).toBe('upstream');
    expect(coldHistoryContinuation({ data: edge, cursor: {} })).toBeUndefined();
    const options = parsePartShellsHeader('v1,cold-window');
    const result = shellMessagePage(initial, options, { limit: '200' });
    expect(result.openchamberColdWindow).toBe(true);
    expect(result.data).toEqual(data.slice(0, 110));
    expect(JSON.parse(Buffer.from(result.cursor.next, 'base64url').toString())).toEqual({
      id: 'msg_91', order: 'desc', direction: 'next',
    });
    expect(shellMessagePage(initial, options, { limit: '200', cursor: 'older' })).toEqual(initial);
    const invalid = { ...initial, data: data.map((message, index) => index === 99 ? { ...message, id: '' } : message) };
    expect(shellMessagePage(invalid, options, { limit: '200' })).toEqual(invalid);
  });

  test('replaces a finished result with a marker and keeps what the collapsed row reads', () => {
    const result = shellMessagePage(page([tool('shell', completed(), { native: { a: 1, b: 2 } })]), new Set());
    const part = result.data[0].content[0];
    expect(part.state.content).toEqual([{ type: 'text', text: '' }]);
    expect(part.state.input).toEqual({ command: 'ls -la', path: '/repo' });
    expect(part.state.metadata).toEqual({
      exit: 0,
      files: [{ file: 'a.ts', additions: 2, deletions: 1 }],
      [CONTENT_SHELL_METADATA_KEY]: { chars: 17 },
    });
    expect(part.time).toEqual({ created: 1, ran: 2, completed: 3 });
    expect('native' in part).toBe(false);
    expect('providerResultState' in part).toBe(false);
    expect(result.cursor).toEqual({ next: 'c1' });
  });

  test('keeps the error of a failed call and shells its partial output', () => {
    const error = { type: 'unknown', message: 'exit 1' };
    const part = shellMessagePage(page([tool('shell', completed({ status: 'error', error }))]), new Set()).data[0].content[0];
    expect(part.state.error).toEqual(error);
    expect(part.state.content).toEqual([{ type: 'text', text: '' }]);
    expect(part.state.metadata[CONTENT_SHELL_METADATA_KEY]).toEqual({ chars: 17 });
  });

  test('leaves running calls, kept tools and subagent calls whole', () => {
    const running = tool('shell', { status: 'running', input: {}, metadata: { output: 'partial' } });
    const kept = tool('grep', completed());
    const subagent = tool('subagent', completed());
    const parts = shellMessagePage(page([running, kept, subagent, tool('edit', completed())]), new Set(['grep'])).data[0].content;
    expect(parts[0].state).toEqual(running.state);
    expect(parts[1].state).toEqual(kept.state);
    expect(parts[2].state).toEqual(subagent.state);
    expect(parts[3].state).toEqual(completed());
  });

  test('keeps whole the results the chat draws a card from: a proposed workflow run and generated images', () => {
    const envelope = (action, ok = true) => [{ type: 'text', text: JSON.stringify({ schemaVersion: 1, ok, action, data: { runId: 'wf_1', images: [{ path: '/a.png' }] } }) }];
    const workflow = tool('openchamber_workflow', completed({ content: envelope('workflow.run') }));
    const image = tool('openchamber_image', completed({ content: envelope('image.generate') }));
    const status = tool('openchamber_workflow', completed({ content: envelope('workflow.status') }));
    const failed = tool('openchamber_workflow', completed({ content: envelope('workflow.run', false) }));
    const parts = shellMessagePage(page([workflow, image, status, failed]), new Set()).data[0].content;
    expect(parts[0].state).toEqual(workflow.state);
    expect(parts[1].state).toEqual(image.state);
    expect(parts[2].state.metadata[CONTENT_SHELL_METADATA_KEY].envelope).toEqual({ ok: true, action: 'workflow.status' });
    expect(parts[3].state.metadata[CONTENT_SHELL_METADATA_KEY].envelope).toEqual({ ok: false, action: 'workflow.run' });
  });

  test('keeps which action an OpenChamber envelope answers and whether it succeeded', () => {
    const envelope = (ok) => JSON.stringify({ schemaVersion: 1, ok, action: 'memory.save', data: { memory: { title: 'Uses bun' } } });
    const marker = (name, text) => shellMessagePage(page([tool(name, completed({ content: [{ type: 'text', text }], metadata: {} }))]), new Set())
      .data[0].content[0].state.metadata[CONTENT_SHELL_METADATA_KEY];
    expect(marker('execute', envelope(true)).envelope).toEqual({ ok: true, action: 'memory.save' });
    expect(marker('execute', JSON.stringify(envelope(false))).envelope).toEqual({ ok: false, action: 'memory.save' });
    expect(marker('openchamber_memory', JSON.stringify(JSON.parse(envelope(true)), null, 2)).envelope).toEqual({ ok: true, action: 'memory.save' });
    // A script's own answer, another tool, or text that only looks like one stays a plain marker.
    expect(marker('execute', '{"saved":true}')).toEqual({ chars: 14 });
    expect(marker('shell', envelope(true)).envelope).toBeUndefined();
    expect(marker('execute', '{"schemaVersion":1, broken').envelope).toBeUndefined();
  });

  test('does not mark a call that had no result to leave out', () => {
    const part = shellMessagePage(page([tool('glob', completed({ content: [], metadata: { count: 0 } }))]), new Set()).data[0].content[0];
    expect(part.state.metadata).toEqual({ count: 0 });
  });

  test('drops fields no client reads and leaves other parts alone', () => {
    const text = { type: 'text', text: 'hello' };
    const signedText = { type: 'text', text: 'signed', native: { itemId: 'i' } };
    const reasoning = { type: 'reasoning', text: 'thinking', native: { encrypted: 'x'.repeat(100) }, time: { created: 1 } };
    const result = shellMessagePage(
      page([text, signedText, reasoning], { native: { responseId: 'r' }, rawFinish: 'stop', snapshot: { start: 'a', end: 'b' } }),
      new Set(),
    );
    const message = result.data[0];
    expect(message.content[0]).toBe(text);
    expect(message.content[1]).toEqual({ type: 'text', text: 'signed' });
    expect(message.content[2]).toEqual({ type: 'reasoning', text: 'thinking', time: { created: 1 } });
    expect('native' in message || 'rawFinish' in message || 'snapshot' in message).toBe(false);
  });

  test('passes through anything that is not a message page', () => {
    const error = { error: 'not found' };
    expect(shellMessagePage(error, new Set())).toBe(error);
  });
});
