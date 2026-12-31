import { binding } from '../../native.js';
import { assertPromptResponse } from '../opencode/prompt-response.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { sessionParentId } from '../session-lineage.js';
import { isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type * as API from '../../../contracts/lib/context-obligatory/runtime.js';
export type { ContextObligatoryOptions, ContextObligatoryEvent, StoredMetadata } from '../../../contracts/lib/context-obligatory/runtime.js';

type Pin = { id: string; createdAt: number; role: 'user' | 'assistant' };
type Message = { data?: unknown; text?: unknown; content?: unknown } | null;
type Entry = { pin: Pin; message: Message };
type Context = { pins: Pin[]; cursor: unknown };
const chronological = (left: Entry, right: Entry) => left.pin.createdAt - right.pin.createdAt;
const context = binding<(metadata: API.StoredMetadata | null | undefined) => Context>('context.pins');
const summary = binding<(recent: Message, cursor: Context['cursor']) => JsonValue | undefined>('context.summary');
const prompt = binding<(results: PromiseSettledResult<Entry>[], compare: typeof chronological) => string | undefined>('context.prompt');
export const createContextObligatoryRuntime: typeof API.createContextObligatoryRuntime = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, persistContextCursor, readSessionMetadata,
}) => {
  const pending = new Set<string>();
  let stopped = false;
  async function restore(id: string, directory: string) {
    const root = `/api/session/${encodeURIComponent(id)}`;
    async function request(suffix: string, text?: string) {
      const path = root + suffix;
      const params = new URLSearchParams();
      if (suffix === '/message') params.set('limit', '20');
      if (directory) params.set('directory', directory);
      const headers = { Accept: 'application/json' };
      const init: RequestInit = { method: 'GET', headers, signal: AbortSignal.timeout(15000) };
      if (text) {
        init.method = 'POST';
        init.body = JSON.stringify({ text, resume: false });
        Object.assign(headers, { 'Content-Type': 'application/json' });
      }
      Object.assign(headers, getOpenCodeAuthHeaders());
      const response = await fetch(`${buildOpenCodeUrl(path, '')}${params.size ? `?${params}` : ''}`, init);
      if (text) await assertPromptResponse(response, 'session.synthetic');
      else if (!response.ok) throw new Error(`OpenCode GET ${path} failed with ${response.status}`);
      const value = unwrapOpenCodeResponse(await response.json().catch(() => null));
      return isRecord(value) ? value : null;
    }
    if (sessionParentId(await request(''))) return;
    const { pins, cursor } = context(await readSessionMetadata(id));
    if (!pins.length) return;
    const next = summary(await request('/message'), cursor);
    if (!next) return;
    const rows = await Promise.allSettled(pins.map(async pin => ({
      pin, message: await request(`/message/${encodeURIComponent(pin.id)}`),
    })));
    const text = prompt(rows, chronological);
    if (!text) return;
    await request('/synthetic', text);
    await persistContextCursor(id, directory, { openchamber: { context_obligatory_last_compaction_message_id: next } });
  }
  return {
    processPayload(event, hint = '') {
      const id = event?.properties?.sessionID;
      if (stopped || event?.type !== 'session.compacted' || !isString(id) || pending.has(id)) return;
      pending.add(id);
      return restore(id, event.properties?.directory || hint)
        .catch(error => console.warn('[context-obligatory] injection failed:', error?.message || error))
        .finally(() => pending.delete(id));
    },
    stop() { stopped = true; },
  };
};
