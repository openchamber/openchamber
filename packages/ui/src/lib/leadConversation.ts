import { z } from 'zod';
import { readContextPart } from './messages/contextParts';
import { parseMetadata } from './metadataParse';
import type { Message, Metadata, Part, ToolPart } from './opencode/model';
import { readPromptOrigin } from './opencode/prompt-origin';
import { projectAssistantContent } from './opencode/projection';
import { readSessionNotice } from './opencode/session-notices';
import { isShownInPlace, renderedPage } from './opencode/tools';
import { scriptCards } from './opencode/script-cards';
import { UI_BLOCK_ANSWER_METADATA_KEY, uiBlockAnswerRecord } from './uiBlockReply';

const wakes = new Set([
  'openchamber-session', 'openchamber-workflow', 'openchamber-wait', 'openchamber-pr-watch',
  'openchamber-watch', 'openchamber-pool', 'openchamber-strategy', 'openchamber-share-answer', 'openchamber-lead-handover',
  'openchamber-publish-reminder', 'openchamber-wake-guard',
  'shell', 'subagent', 'codemode',
]);

const scheduleSchema = z.object({ id: z.string().trim().min(1) });
const wakeSource = z.string();

export function leadInput(message: Message): 'human' | 'background' | undefined {
  if (message.role === 'user') {
    const schedule = message.metadata?.schedule;
    const scheduled = schedule && scheduleSchema.safeParse(schedule).success;
    return scheduled || readPromptOrigin(message) ? 'background' : 'human';
  }
  if (message.role !== 'synthetic') return;
  const source = wakeSource.safeParse(message.metadata?.source).data;
  if (source && wakes.has(source)) return 'background';
  const answer = message.metadata?.[UI_BLOCK_ANSWER_METADATA_KEY];
  if (answer && parseMetadata(uiBlockAnswerRecord, answer).success) return 'human';
  if (message.metadata?.openchamberLeadAnswer || source === 'openchamber-page-answer') {
    const notice = readSessionNotice(message);
    if (notice?.kind === 'lead-answer' || (notice?.kind === 'page-answer' && notice.outcome !== 'ui-not-drawn')) return 'human';
  }
}

export function createLeadRun() {
  let answering = false;
  let background = false;
  return (message: Message, input: ReturnType<typeof leadInput>) => {
    if (message.role === 'user' || message.role === 'synthetic') {
      if (message.pending) return background;
      if (input === 'human') {
        answering = true;
        background = false;
      } else if (input === 'background' && !answering) {
        background = true;
      }
    } else if (message.role === 'assistant') {
      answering = !background && !(message.finish === 'stop' || message.finish === 'error' || message.error || message.closedLocally);
    } else if (message.role === 'idle') {
      answering = false;
    }
    return background;
  };
}

const replyBody = z.object({ text: z.string(), at: z.number() });
type Replies = Map<string, { id: string; text: string; at: number }[]>;
const sessionReplies = new WeakMap<object, Replies>();
const publicationSchema = z.object({ openchamber: z.object({
  leadPublished: z.record(z.string(), z.unknown()),
  leadReplies: z.record(z.string(), z.unknown()).optional(),
}) }).transform(({ openchamber }) => {
  const replies: Replies = new Map();
  for (const [id, value] of Object.entries(openchamber.leadReplies ?? {})) {
    const split = id.lastIndexOf('_published_');
    if (split < 1 || openchamber.leadPublished[id] !== true) continue;
    const body = replyBody.safeParse(value);
    if (!body.success) continue;
    const anchor = id.slice(0, split);
    const list = replies.get(anchor) ?? [];
    list.push({ id, ...body.data });
    replies.set(anchor, list);
  }
  for (const list of replies.values()) list.sort((a, b) => a.id.localeCompare(b.id));
  if (replies.size) sessionReplies.set(openchamber.leadPublished, replies);
  return openchamber.leadPublished;
});
export const leadPublications = (metadata?: Metadata) =>
  parseMetadata(publicationSchema, metadata).data;

type Entry = { info: Message; parts: Part[] };
const boundaries = new WeakSet<Message>();
const replyBoundaries = new WeakMap<Entry, Entry>();
type Blocks = (text: string) => string;
const publications = new WeakMap<Entry, { full: boolean; blocks?: Blocks; entries: Entry[] }>();
const projected = new WeakSet<Message>();
export const isLeadProjection = (info: Message) => projected.has(info);
const directPages = new WeakMap<Entry, Entry>();
const pageOwners = new WeakSet<Message>();
export const keepsLeadPages = (info: Message) => projected.has(info) || pageOwners.has(info);

function directEntry(record: Entry): Entry {
  const cached = directPages.get(record);
  if (cached) return cached;
  const hasPage = record.parts.some((part) => part.type === 'tool' &&
    (renderedPage(part.tool, part.state) || scriptCards(part).some((card) => card.tool === 'openchamber_render')));
  const entry = hasPage ? { ...record, info: { ...record.info } } : record;
  if (hasPage) pageOwners.add(entry.info);
  directPages.set(record, entry);
  return entry;
}
export const isLeadBoundary = (info: Message) => boundaries.has(info);

function replyBoundary(record: Entry): Entry {
  const cached = replyBoundaries.get(record);
  if (cached) return cached;
  const entry = { info: { ...record.info }, parts: [] };
  boundaries.add(entry.info);
  replyBoundaries.set(record, entry);
  return entry;
}

export const mayHaveReplyBlock = (part: Part) => part.type === 'text' && (part.text.includes('openui') || /root[ \t]*=[ \t]*Stack[ \t]*\(/.test(part.text));

export const isLeadChatCard = (part: ToolPart) =>
  (part.tool === 'openchamber_render' || part.tool === 'openchamber_secret') && isShownInPlace(part.tool, part.state);

function publication(record: Entry, full: boolean, blocks?: Blocks): Entry[] {
  const cached = publications.get(record);
  if (cached && cached.full === full && cached.blocks === blocks) return cached.entries;
  const parts: Part[] = [];
  for (const part of record.parts) {
    if (part.type === 'tool' && isLeadChatCard(part)) parts.push(part);
    if (part.type === 'tool' && part.tool === 'execute') {
      parts.push(...scriptCards(part).filter(isLeadChatCard));
    }
    if (part.type !== 'text') continue;
    if (full) parts.push(part);
    else if (blocks && mayHaveReplyBlock(part)) {
      const text = blocks(part.text);
      if (text) parts.push({ ...part, text });
    }
  }
  if (!parts.length || record.info.role !== 'assistant') {
    publications.set(record, { full, blocks, entries: [] });
    return [];
  }
  const info = { ...record.info };
  if (!full) {
    delete info.error;
    delete info.retry;
    delete info.closedLocally;
    delete info.snapshot;
    if (info.finish === 'error') delete info.finish;
  }
  projected.add(info);
  const boundary: Message = {
    id: `published:${info.id}`, role: 'synthetic', sessionID: info.sessionID, time: info.time, text: '',
  };
  boundaries.add(boundary);
  const entries = [{ info: boundary, parts: [] }, { info, parts }];
  publications.set(record, { full, blocks, entries });
  return entries;
}

export function leadConversation(records: Entry[], published?: ReturnType<typeof leadPublications>, blocks?: Blocks, streamingId?: string | null) {
  const observe = createLeadRun();
  let background = false;
  let hasHuman = false;
  let context: Entry[] = [];
  const messages: Entry[] = [];
  const replies = published && sessionReplies.get(published);
  const loaded = replies && new Map(records.map(record => [record.info.id, record]));
  const included = new Set<string>();
  let stream: { record: Entry; index: number; count: number; background: boolean; full: boolean } | undefined;
  for (const record of records) {
    const message = record.info;
    if (included.has(message.id)) continue;
    const input = leadInput(message);
    background = observe(message, input);
    if (input === 'human') {
      if (message.role === 'user') messages.push(...context);
      context = [];
      messages.push(message.role === 'synthetic' && message.metadata?.[UI_BLOCK_ANSWER_METADATA_KEY] ? replyBoundary(record) : record);
      hasHuman = true;
    } else if (input === 'background') {
      context = [];
    } else if (message.role === 'compaction') {
      messages.push(record);
    } else if (message.role === 'assistant' || message.role === 'idle') {
      const index = messages.length;
      const full = message.role === 'assistant' && published?.[message.id] === true && message.finish === 'stop'
          && message.time.completed !== undefined && !message.error && !message.closedLocally;
      if (!background) messages.push(directEntry(record));
      else if (message.role === 'assistant') messages.push(...publication(record, full, blocks));
      if (message.role === 'assistant' && message.id === streamingId) {
        stream = { record, index, count: messages.length - index, background, full };
      }
      if (message.role === 'assistant' && loaded) {
        for (const { id, text, at } of replies?.get(message.id) ?? []) {
          included.add(id);
          const existing = loaded.get(id);
          if (existing?.parts.some(part => part.type === 'text' && part.text === text) && existing.info.role === 'assistant' && existing.info.finish === 'stop') {
            messages.push(...publication(existing, true));
            continue;
          }
          const { sessionID, agent, providerID, modelID } = message;
          const time = { created: at, completed: at };
          const parts = projectAssistantContent([{ type: 'text', text }], { sessionID, messageID: id, ...time });
          messages.push(...publication({ info: { id, sessionID, role: 'assistant', agent, providerID, modelID, time, finish: 'stop' }, parts }, true));
        }
      }
    } else if (message.role === 'synthetic' && readContextPart({ type: 'text', metadata: message.metadata })) {
      context.push(record);
    }
  }
  return { messages, hasHuman, background, stream };
}

export function withLeadStream(base: ReturnType<typeof leadConversation>, parts: Part[], blocks?: Blocks) {
  const slot = base.stream;
  if (!slot || (slot.record.parts === parts && !blocks)) return base;
  const record = { ...slot.record, parts };
  const entries = slot.background ? publication(record, slot.full, blocks) : [directEntry(record)];
  if (!entries.length && !slot.count) return base;
  const messages = base.messages.slice();
  messages.splice(slot.index, slot.count, ...entries);
  return { ...base, messages };
}
