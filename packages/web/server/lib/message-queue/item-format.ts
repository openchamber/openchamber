import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';
import type { ScheduledTaskProvenance } from '../scheduled-tasks/existing-session.js';
import { parseAttachment, toPublicAttachment, type PublicQueuedAttachment, type QueuedAttachment } from './attachments.js';
import { isClientKey } from './enqueue-cancels.js';
import { parseSendConfig, type QueueSendConfig } from './send-config.js';
import { parseQueuedSkills, parseSkillInstructions, type SkillInstruction } from './skills.js';

const CONTENT_CHAR_LIMIT = 200_000;
const CONTEXT_PART_KINDS = new Set(['context', 'instruction', 'synthetic']);
const MESSAGE_ID_PATTERN = /^msg_[A-Za-z0-9]{8,64}$/;

const textSchema = z.unknown().transform((value) => isString(value) ? value : '');
export type QueueTextInput = z.input<typeof textSchema>;
const asText = textSchema.parse;
export const asNonEmptyString = z.unknown().transform((value) => isString(value) && value.trim() ? value.trim() : '').parse;
const recordSchema = z.unknown().transform((value) => isRecord(value) ? value : null);
export const asRecord = recordSchema.parse;
export type QueueRecord = NonNullable<z.output<typeof recordSchema>>;
export const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const listSchema = z.unknown().transform((value) => isList(value) ? value : null);
export type QueueListInput = z.input<typeof listSchema>;
export const asList = listSchema.parse;
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
export const asCount = z.unknown().transform((value) => isFiniteNumber(value) && value >= 0 ? Math.floor(value) : null).parse;
export const hasReadableFields = (value: unknown): value is { agent?: unknown; message?: unknown; status?: unknown; statusCode?: unknown } => value !== null && value !== undefined;
export const isInteger = (value: unknown): value is number => Number.isInteger(value);

interface QueuedGoal {
  tokenBudget: number | null;
  objective?: string;
}

export type QueuedContextPart =
  | { kind: 'context'; text: string; metadata: QueueRecord; instructions?: string }
  | { kind: 'instruction' | 'synthetic'; text: string; metadata?: never };

interface QueuedItemInput {
  content: string;
  text: string;
  paused?: true;
  agentMention?: string;
  skills?: string[];
  attachments: QueuedAttachment[];
  context: QueuedContextPart[];
  contextPreview?: string;
  sendConfig: QueueSendConfig;
  goal?: QueuedGoal;
  scheduledTask?: ScheduledTaskProvenance;
}

export interface QueuedItem extends QueuedItemInput {
  id: string;
  createdAt: number;
  clientKey?: string;
  syntheticIds?: string[];
  skillInstructions?: SkillInstruction[];
}

export interface PublicQueuedItem extends Omit<QueuedItem, 'context' | 'syntheticIds' | 'skillInstructions' | 'attachments'> {
  attachments: PublicQueuedAttachment[];
}

const parseGoal = z.unknown().transform((value): QueuedGoal | null => {
  if (value === undefined) return null;
  const raw = asRecord(value);
  if (!raw) throw new TypeError('invalid goal');
  const tokenBudget = raw.tokenBudget ?? null;
  if (tokenBudget !== null && !(isInteger(tokenBudget) && tokenBudget > 0)) throw new TypeError('invalid goal tokenBudget');
  const goal: QueuedGoal = { tokenBudget };
  const objective = asNonEmptyString(raw.objective);
  if (objective) goal.objective = objective;
  return goal;
}).parse;

const isContextKind = (value: unknown): value is QueuedContextPart['kind'] => isString(value) && CONTEXT_PART_KINDS.has(value);

const parseContextPart = z.unknown().transform((value): QueuedContextPart | null => {
  const raw = asRecord(value);
  if (!raw || !isContextKind(raw.kind)) return null;
  const text = asText(raw.text);
  if (raw.kind !== 'context') return { kind: raw.kind, text };
  const metadata = asRecord(raw.metadata);
  if (!metadata) return null;
  const part: QueuedContextPart = { kind: 'context', text, metadata };
  const instructions = asNonEmptyString(raw.instructions);
  if (instructions) part.instructions = instructions;
  return part;
}).parse;

const queuedItemInputSchema = z.unknown().transform((value): QueuedItemInput => {
  const raw = asRecord(value);
  if (!raw) throw new TypeError('item is required');
  const content = asText(raw.content).replace(/^\n+|\n+$/g, '');
  if (content.length > CONTENT_CHAR_LIMIT) throw new TypeError('item content is too long');
  const text = raw.text === undefined ? content : asText(raw.text);
  const attachments = (asList(raw.attachments) ?? []).map((entry) => parseAttachment(entry));
  if (!attachments.every((attachment) => attachment !== null)) throw new TypeError('invalid attachment');
  const context = (asList(raw.context) ?? []).map((entry) => parseContextPart(entry));
  if (!context.every((part) => part !== null)) throw new TypeError('invalid context part');
  if (!text.trim() && attachments.length === 0 && context.length === 0) {
    throw new TypeError('item needs text, attachments, or context');
  }
  const sendConfig = parseSendConfig(raw.sendConfig);
  const provenance = asRecord(raw.scheduledTask);
  const projectId = asNonEmptyString(provenance?.projectId);
  const taskId = asNonEmptyString(provenance?.taskId);
  if (provenance && (!projectId || !taskId)) throw new TypeError('invalid scheduledTask provenance');
  if (!sendConfig && !provenance) throw new TypeError('item sendConfig with providerID and modelID is required');
  const goal = parseGoal(raw.goal);
  if (goal && !text.trim()) throw new TypeError('a goal needs message text');
  const item: QueuedItemInput = { content, text, attachments, context, sendConfig: sendConfig ?? {} };
  if (raw.paused === true && !provenance) item.paused = true;
  const agentMention = asNonEmptyString(raw.agentMention);
  if (agentMention) item.agentMention = agentMention;
  const skills = parseQueuedSkills(raw.skills);
  if (skills.length > 0) item.skills = skills;
  const contextPreview = asNonEmptyString(raw.contextPreview).slice(0, 103);
  if (contextPreview) item.contextPreview = contextPreview;
  if (goal) item.goal = goal;
  if (provenance) {
    item.scheduledTask = { projectId, taskId };
    const agent = asNonEmptyString(hasReadableFields(raw.sendConfig) ? raw.sendConfig.agent : undefined);
    if (agent) item.sendConfig.agent = agent;
  }
  return item;
});
export type QueueItemInput = z.input<typeof queuedItemInputSchema>;
export const parseQueuedItemInput = queuedItemInputSchema.parse;

const queuedItemUpdateSchema = z.union([
  z.strictObject({ paused: z.boolean() }),
  z.strictObject({ text: z.string().max(CONTENT_CHAR_LIMIT), previousText: z.string() }),
]);

const queuedItemUpdateBoundary = z.unknown().transform((value) => {
  const result = queuedItemUpdateSchema.safeParse(value);
  if (!result.success) throw new TypeError('invalid queued message update');
  return result.data;
});
export type QueueItemUpdateInput = z.input<typeof queuedItemUpdateBoundary>;
export const parseQueuedItemUpdate = queuedItemUpdateBoundary.parse;

export const parseStoredItem = z.unknown().transform((value): QueuedItem | null => {
  const raw = asRecord(value);
  const id = raw ? asNonEmptyString(raw.id) : '';
  if (!raw || !id) return null;
  try {
    const item: QueuedItem = { id, createdAt: asCount(raw.createdAt) ?? Date.now(), ...parseQueuedItemInput(raw) };
    if (isClientKey(asText(raw.clientKey))) item.clientKey = asText(raw.clientKey);
    const syntheticIds = asList(raw.syntheticIds) ?? [];
    if (syntheticIds.length > 0 && syntheticIds.every((entry): entry is string => MESSAGE_ID_PATTERN.test(asText(entry)))) item.syntheticIds = syntheticIds;
    const skillInstructions = parseSkillInstructions(raw.skillInstructions).filter((instruction) => MESSAGE_ID_PATTERN.test(instruction.id));
    if (skillInstructions.length > 0) item.skillInstructions = skillInstructions;
    return item;
  } catch {
    return null;
  }
}).parse;

export const toPublicItem = (item: QueuedItem): PublicQueuedItem => {
  const publicItem: PublicQueuedItem = {
    id: item.id, createdAt: item.createdAt, content: item.content, text: item.text,
    attachments: item.attachments.map(toPublicAttachment),
    sendConfig: { ...item.sendConfig },
  };
  if (item.paused) publicItem.paused = true;
  if (item.clientKey) publicItem.clientKey = item.clientKey;
  if (item.agentMention) publicItem.agentMention = item.agentMention;
  if (item.skills) publicItem.skills = [...item.skills];
  const contextPreview = item.contextPreview || item.context
    .filter((part) => part.kind !== 'instruction')
    .map((part) => asNonEmptyString(asRecord(part.metadata?.openchamberContext)?.text) || part.text.trim())
    .find(Boolean);
  if (contextPreview) {
    const [firstLine = ''] = contextPreview.split('\n', 1);
    publicItem.contextPreview = firstLine.slice(0, 100)
      + (contextPreview.length > firstLine.length || firstLine.length > 100 ? '...' : '');
  }
  if (item.goal) publicItem.goal = { ...item.goal };
  if (item.scheduledTask) publicItem.scheduledTask = { ...item.scheduledTask };
  return publicItem;
};
