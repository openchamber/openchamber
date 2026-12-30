import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { addRetryKind, addSessionModel, RETRY_HOOK, SUMMARY_CONTEXT, SUMMARY_HOOK } from './retry-kind-plugin.mjs';

const PREPARE = 'Effect.fn("SessionModelRequest.prepare")(function* (kind, input, shape) {';

describe('addRetryKind', () => {
  test('tells the retry hook the request kind and keeps the decision the hook makes', async () => {
    const source = `export const make = (kind, hooks, Effect) => ({ ${RETRY_HOOK} }); // ${PREPARE}`;
    const { make } = await import(`data:text/javascript,${encodeURIComponent(addRetryKind(source))}`);
    const hooks = {
      trigger: (_domain, _name, event) => {
        if (event.kind === 'compaction') event.decision = { retry: true, delay: 0 };
        return { pipe: () => event };
      },
    };
    const event = { attempt: 2, decision: { retry: false } };
    make('compaction', hooks, {}).retry(event);
    expect(event).toEqual({ attempt: 2, kind: 'compaction', decision: { retry: true, delay: 0 } });
  });

  test("tells the retry hook of a summary the session's resolved model", async () => {
    const source = `export const select = (context, model) => ({ ${SUMMARY_CONTEXT} });
export const deliver = (context, prepared) => ({ ${SUMMARY_HOOK} }); // Effect.fn("SessionCompaction.compact")`;
    const { select, deliver } = await import(`data:text/javascript,${encodeURIComponent(addSessionModel(source))}`);
    const own = { ref: { providerID: 'anthropic', id: 'claude-opus' } };
    const separate = { ref: { providerID: 'anthropic', id: 'claude-haiku' } };
    for (const model of [own, separate]) {
      const event = { decision: { retry: false } };
      deliver(select({ model: own }, model).context, { retry: (seen) => { seen.decision = { retry: true, delay: 0 }; } }).hook(event);
      expect(event).toEqual({ sessionModel: own.ref, decision: { retry: true, delay: 0 } });
    }
  });

  test.each([['request builder', addRetryKind], ['compaction', addSessionModel]])('rewrites the installed OpenCode %s once', (_, rewrite) => {
    const server = fs.realpathSync(path.resolve(import.meta.dirname, '../node_modules/@opencode/server'));
    const chunks = path.join(server, '..', 'core', 'dist', 'chunks');
    const rewritten = fs.readdirSync(chunks)
      .filter((name) => name.endsWith('.js'))
      .filter((name) => rewrite(fs.readFileSync(path.join(chunks, name), 'utf8')) !== undefined);
    expect(rewritten).toHaveLength(1);
  });

  test('refuses a request builder whose retry hook changed, and leaves other code alone', () => {
    expect(() => addRetryKind(PREPARE)).toThrow('Cannot find the OpenCode session retry hook');
    expect(addRetryKind('const a = 1;')).toBeUndefined();
    expect(() => addSessionModel('Effect.fn("SessionCompaction.compact")')).toThrow('Cannot find the OpenCode compaction model');
    expect(addSessionModel('const a = 1;')).toBeUndefined();
  });
});
