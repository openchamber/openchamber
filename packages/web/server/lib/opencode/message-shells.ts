
import { z } from 'zod';
import { readToolEnvelope } from '../openchamber-control/tool-envelope.js';
import { isRecord, isString } from '../shared/object-guards.js';

interface ShellToolInput {
  native?: unknown;
  state?: unknown;
  name?: unknown;
}

export const PART_SHELLS_HEADER = 'x-openchamber-part-shells';
const COLD_WINDOW_OPTION = 'cold-window';
const COLD_HISTORY_PAGE_SIZE = 100;
const COLD_HISTORY_PROBE_SIZE = COLD_HISTORY_PAGE_SIZE + 1;
const COLD_HISTORY_MAX_SIZE = 200;
type MessagePageQuery = { cursor?: unknown; type?: unknown; order?: unknown; limit?: unknown };

const isColdHistoryRecord = <Record>(message: Record) => (
  isRecord(message) && isString(message.id) && Boolean(message.id) && isString(message.type)
);

const coldPromptBoundary = (messages: unknown[]) => {
  let prompts = 0;
  for (const [index, message] of messages.entries()) {
    if (!isRecord(message)) continue;
    if (prompts === 10 && message.type !== 'synthetic') return index;
    if (message.type === 'user') {
      prompts += 1;
    }
  }
  return undefined;
};

const coldHistoryRequested = (keepWhole: ReadonlySet<string>, query: MessagePageQuery) => (
  query.limit === '200' && query.cursor === undefined && query.type === undefined
  && (query.order === undefined || query.order === 'desc') && keepWhole.has(COLD_WINDOW_OPTION)
);

export const coldHistoryContinuation = <Payload>(payload: Payload): string | undefined => {
  if (!isRecord(payload) || !Array.isArray(payload.data) || payload.data.length !== COLD_HISTORY_PROBE_SIZE
    || !isRecord(payload.cursor) || !isString(payload.cursor.next) || !payload.cursor.next) return undefined;
  return coldPromptBoundary(payload.data) === undefined ? payload.cursor.next : undefined;
};

export async function readMessageShellPage<Result extends { upstream: Response; payload: unknown }>(
  upstreamPath: string,
  keepWhole: ReadonlySet<string>,
  query: MessagePageQuery,
  read: (path: string) => Promise<Result>,
) {
  if (!coldHistoryRequested(keepWhole, query)) return read(upstreamPath);
  const url = new URL(upstreamPath, 'http://localhost');
  url.searchParams.set('limit', String(COLD_HISTORY_PROBE_SIZE));
  const first = await read(`${url.pathname}${url.search}`);
  const { payload } = first;
  if (!first.upstream.ok || !isRecord(payload) || !Array.isArray(payload.data) || payload.data.length !== COLD_HISTORY_PROBE_SIZE) return first;
  const cursor = coldHistoryContinuation(payload);
  if (!cursor) return first;
  url.searchParams.set('limit', String(COLD_HISTORY_MAX_SIZE - COLD_HISTORY_PROBE_SIZE));
  url.searchParams.delete('order');
  url.searchParams.set('cursor', cursor);
  const older = await read(`${url.pathname}${url.search}`).catch(() => null);
  if (!older?.upstream.ok || !isRecord(older.payload) || !Array.isArray(older.payload.data)
    || older.payload.data.length === 0 || !older.payload.data.every(isColdHistoryRecord)
    || !isRecord(older.payload.cursor)
    || (older.payload.cursor.next !== undefined && !isString(older.payload.cursor.next))) return read(upstreamPath);
  return {
    ...first,
    payload: {
      ...payload,
      data: [...payload.data, ...older.payload.data],
      cursor: { previous: isRecord(payload.cursor) ? payload.cursor.previous : undefined, next: older.payload.cursor.next },
    },
  };
}

const trimColdMessagePage = <Payload>(payload: Payload) => {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return payload;
  if (payload.data.length <= COLD_HISTORY_PAGE_SIZE || !payload.data.every(isColdHistoryRecord)) return payload;
  const keep = Math.max(COLD_HISTORY_PAGE_SIZE, coldPromptBoundary(payload.data) ?? payload.data.length);
  const last: unknown = payload.data[keep - 1];
  if (keep === payload.data.length || !isRecord(last) || !isString(last.id)) return payload;
  const next = Buffer.from(JSON.stringify({ id: last.id, order: 'desc', direction: 'next' })).toString('base64url');
  const cursor = isRecord(payload.cursor) ? { ...payload.cursor, next } : { next };
  return { ...payload, data: payload.data.slice(0, keep), cursor, openchamberColdWindow: true };
};

export const CONTENT_SHELL_METADATA_KEY = 'openchamberContentShell';

const ALWAYS_WHOLE_TOOLS = new Set(['subagent', 'task', 'edit', 'write', 'patch']);

export const parsePartShellsHeader = (value: string | string[] | undefined) => {
  if (!isString(value)) return null;
  const [version, ...tools] = value.split(',').map((token) => token.trim());
  if (version !== 'v1') return null;
  return new Set(tools.filter(Boolean));
};

const textLength = (content: unknown[]) => {
  let chars = 0;
  for (const item of content) {
    if (isRecord(item) && item.type === 'text' && isString(item.text)) chars += item.text.length;
  }
  return chars;
};

const isEnvelopeTool = <Name>(name: Name) => name === 'execute' || String(name).startsWith('openchamber');
const MAX_ENVELOPE_CHARS = 256 * 1024;
const ACTIONS_THE_CHAT_DRAWS_FROM_THEIR_RESULT = new Set(['workflow.run', 'image.generate']);

const singleTextSchema = z.tuple([z.object({ type: z.literal('text'), text: z.string().max(MAX_ENVELOPE_CHARS) })]);

const envelopeSummary = (content: unknown[]) => {
  const single = singleTextSchema.safeParse(content);
  if (!single.success) return undefined;
  const { text } = single.data[0];
  const head = text.trimStart();
  if ((head[0] !== '{' && head[0] !== '"') || !head.slice(0, 48).includes('schemaVersion')) return undefined;
  const envelope = readToolEnvelope(text);
  return envelope ? { ok: envelope.ok, action: envelope.action } : undefined;
};

const shellTool = (part: ShellToolInput, keepWhole: ReadonlySet<string>) => {
  const { native: _native, ...tool } = part;
  const state = tool.state;
  if (!isRecord(state) || (state.status !== 'completed' && state.status !== 'error')) return tool;
  if (isString(tool.name) && (keepWhole.has(tool.name) || ALWAYS_WHOLE_TOOLS.has(tool.name))) return tool;
  const content = Array.isArray(state.content) ? state.content : [];
  const metadata = isRecord(state.metadata) ? state.metadata : {};
  const { output: _output, ...keptMetadata } = metadata;
  if (content.length === 0 && _output === undefined) return tool;
  const envelope = isEnvelopeTool(tool.name) ? envelopeSummary(content) : undefined;
  if (envelope?.ok && ACTIONS_THE_CHAT_DRAWS_FROM_THEIR_RESULT.has(envelope.action)) return tool;
  const marker = envelope ? { chars: textLength(content), envelope } : { chars: textLength(content) };
  return {
    ...tool,
    state: {
      ...state,
      content: [{ type: 'text', text: '' }],
      metadata: { ...keptMetadata, [CONTENT_SHELL_METADATA_KEY]: marker },
    },
  };
};

const shellPart = <Part>(part: Part, keepWhole: ReadonlySet<string>) => {
  if (!isRecord(part)) return part;
  if (part.type === 'tool') return shellTool(part, keepWhole);
  if ((part.type === 'reasoning' || part.type === 'text') && 'native' in part) {
    const { native: _native, ...rest } = part;
    return rest;
  }
  return part;
};

const shellMessage = <Message>(message: Message, keepWhole: ReadonlySet<string>) => {
  if (!isRecord(message)) return message;
  const { native: _native, rawFinish: _rawFinish, snapshot: _snapshot, ...kept } = message;
  if (!Array.isArray(kept.content)) return kept;
  return { ...kept, content: kept.content.map((part) => shellPart(part, keepWhole)) };
};

export const shellMessagePage = <Payload>(payload: Payload, keepWhole: ReadonlySet<string>, query?: MessagePageQuery) => {
  const window = query && coldHistoryRequested(keepWhole, query)
    ? trimColdMessagePage(payload) : payload;
  if (!isRecord(window) || !Array.isArray(window.data)) return window;
  return { ...window, data: window.data.map((message) => shellMessage(message, keepWhole)) };
};
