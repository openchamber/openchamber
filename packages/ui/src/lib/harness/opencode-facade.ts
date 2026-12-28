import { z } from 'zod';
import { normalizePath } from '@/lib/pathNormalization';
import type { HarnessRequestResponse } from './types';
import type {
  FormRequest,
  Message,
  Part,
  PermissionRequest,
  PermissionReply,
  Session,
} from '@/lib/opencode/model';
import {
  harnessIdFromProviderId,
  isHarnessIntegrationEnabled,
  isHarnessSessionId,
  toFormRequest,
  toPermissionRequest,
  type AdaptedHarnessConversation,
} from './adapt';
import {
  archiveHarnessSession,
  configureHarnessSession,
  createHarnessSession,
  deleteHarnessSession,
  getHarnessSession,
  getHarnessTimelineAll,
  listHarnessSessions,
  sendHarnessPrompt,
  interruptHarnessSession,
  respondHarnessRequest,
  type HarnessPromptContentBlock,
} from './client';
import {
  forgetHarnessSession,
  rememberHarnessSession,
  seedHarnessTimeline,
} from './sync';

type OpenCodeHarnessFile = {
  mime: string;
  url: string;
  filename?: string;
};

export const listHarnessSessionsForOpenCode = async (input: {
  directory?: string | null;
  global?: boolean;
}): Promise<Session[]> => {
  if (!isHarnessIntegrationEnabled()) return [];
  try {
    const sessions = await listHarnessSessions({ includeArchived: true });
    const directory = input.directory ? normalizePath(input.directory) : null;
    return sessions
      .filter((session) => input.global || !directory || normalizePath(session.directory) === directory)
      .map((session) => rememberHarnessSession(session));
  } catch {
    return [];
  }
};

export const createHarnessSessionForOpenCode = async (input: {
  id?: string;
  title?: string;
  directory: string;
  model: { providerID: string; id: string; variant?: string | null };
}): Promise<Session | null> => {
  const harnessId = harnessIdFromProviderId(input.model.providerID);
  if (!harnessId) return null;
  const createInput: Parameters<typeof createHarnessSession>[0] = {
    harnessId,
    directory: input.directory,
    model: input.model.id,
  };
  if (input.id) createInput.id = input.id;
  if (input.title) createInput.title = input.title;
  if (input.model.variant) createInput.thinkingOption = input.model.variant;
  const created = await createHarnessSession(createInput);
  return rememberHarnessSession(created);
};

export const getHarnessSessionForOpenCode = async (sessionId: string): Promise<Session> => {
  const session = await getHarnessSession(sessionId);
  return rememberHarnessSession(session);
};

export const deleteHarnessSessionForOpenCode = async (sessionId: string): Promise<void> => {
  await deleteHarnessSession(sessionId);
  forgetHarnessSession(sessionId);
};

export const renameHarnessSessionForOpenCode = async (sessionId: string, title: string): Promise<void> => {
  const updated = await configureHarnessSession(sessionId, { title });
  rememberHarnessSession(updated);
};

export const archiveHarnessSessionForOpenCode = async (sessionId: string, archived: boolean): Promise<Session> => {
  const updated = await archiveHarnessSession(sessionId, archived);
  return rememberHarnessSession(updated);
};

const loadConversation = async (sessionId: string): Promise<AdaptedHarnessConversation> => {
  const session = await getHarnessSession(sessionId);
  const entries = await getHarnessTimelineAll(sessionId);
  return seedHarnessTimeline(session, entries);
};

export const getHarnessMessagesForOpenCode = async (
  sessionId: string,
  options?: { limit?: number; cursor?: string; order?: 'asc' | 'desc' },
): Promise<{
  items: Array<{ info: Message; parts: Part[] }>;
  cursor: { previous?: string; next?: string };
}> => {
  const conversation = await loadConversation(sessionId);
  const ascending = conversation.messages.map((info) => ({
    info,
    parts: conversation.partsByMessageId[info.id] ?? [],
  }));
  const descending = [...ascending].reverse();
  const limit = Math.max(1, options?.limit ?? 500);
  const offset = options?.cursor ? Math.max(0, Number.parseInt(options.cursor, 10) || 0) : 0;
  const items = descending.slice(offset, offset + limit);
  const nextOffset = offset + items.length;
  return {
    items,
    cursor: nextOffset < descending.length ? { next: String(nextOffset) } : {},
  };
};

export const getHarnessSessionMessageForOpenCode = async (
  sessionId: string,
  messageId: string,
): Promise<{ info: Message; parts: Part[] } | null> => {
  const conversation = await loadConversation(sessionId);
  const info = conversation.messages.find((message) => message.id === messageId);
  if (!info) return null;
  return { info, parts: conversation.partsByMessageId[info.id] ?? [] };
};

export const sendHarnessPromptForOpenCode = async (input: {
  sessionId: string;
  text: string;
  files?: readonly OpenCodeHarnessFile[];
  messageId: string;
  delivery?: string;
  model?: { providerID: string; id: string; variant?: string | null };
}): Promise<void> => {
  if (input.model) await configureHarnessModelForOpenCode(input.sessionId, input.model);
  const content: HarnessPromptContentBlock[] = [];
  if (input.text.length > 0) content.push({ type: 'text', text: input.text });
  for (const file of input.files ?? []) {
    if (!file.mime.startsWith('image/') || !file.url.startsWith('data:')) continue;
    const comma = file.url.indexOf(',');
    if (comma < 0) continue;
    const metadata = file.url.slice(5, comma);
    const payload = file.url.slice(comma + 1);
    const block: HarnessPromptContentBlock = {
      type: 'image',
      data: payload,
      mimeType: file.mime,
    };
    if (file.filename) block.name = file.filename;
    content.push(block);
    void metadata;
  }
  if (content.length === 0) throw new Error('Message must have at least one part (text or file)');
  await sendHarnessPrompt(input.sessionId, {
    content,
    clientMessageId: input.messageId,
    delivery: input.delivery === 'steer' ? 'steer' : 'auto',
  });
};

export const configureHarnessModelForOpenCode = async (
  sessionId: string,
  model: { providerID: string; id: string; variant?: string | null },
): Promise<void> => {
  if (!isHarnessSessionId(sessionId)) return;
  const harnessId = harnessIdFromProviderId(model.providerID);
  if (!harnessId) return;
  const session = await getHarnessSession(sessionId);
  if (session.harnessId !== harnessId) return;
  if (session.status === 'running' || session.status === 'archived') return;
  const nextModel = model.id;
  const nextThinking = model.variant ?? undefined;
  if (session.config.model === nextModel && (nextThinking === undefined || nextThinking === session.config.thinkingOption)) return;
  const changes: Parameters<typeof configureHarnessSession>[1] = {};
  if (session.config.model !== nextModel) changes.model = nextModel;
  if (nextThinking !== undefined && session.config.thinkingOption !== nextThinking) changes.thinkingOption = nextThinking;
  if (Object.keys(changes).length === 0) return;
  const updated = await configureHarnessSession(sessionId, changes);
  rememberHarnessSession(updated);
};

export const interruptHarnessForOpenCode = async (sessionId: string): Promise<void> => {
  await interruptHarnessSession(sessionId);
};

export const replyHarnessFormForOpenCode = async (
  sessionId: string,
  formId: string,
  answer: Record<string, string | number | boolean | string[] | 'Infinity' | '-Infinity' | 'NaN'>,
): Promise<void> => {
  const raw = Object.values(answer)[0];
  const boolean = z.boolean().safeParse(raw);
  const value = Array.isArray(raw)
    ? raw.join(', ')
    : boolean.success
      ? boolean.data ? 'yes' : 'no'
      : String(raw ?? '');
  await respondHarnessRequest(sessionId, formId, {
    kind: 'question',
    answers: [value],
    message: value,
  });
};

export const cancelHarnessFormForOpenCode = async (
  sessionId: string,
  formId: string,
  message?: string,
): Promise<void> => {
  await respondHarnessRequest(sessionId, formId, {
    kind: 'question',
    answers: [],
    message: message ?? '',
  });
};

export const replyHarnessPermissionForOpenCode = async (
  sessionId: string,
  requestId: string,
  reply: PermissionReply,
  message?: string,
): Promise<void> => {
  const response: HarnessRequestResponse = {
    kind: 'permission',
    behavior: reply === 'reject' ? 'deny' : 'allow',
  };
  if (message) response.message = message;
  await respondHarnessRequest(sessionId, requestId, response);
};

export const listPendingHarnessFormsForOpenCode = async (directories?: readonly string[]): Promise<FormRequest[]> => {
  if (!isHarnessIntegrationEnabled()) return [];
  try {
    const sessions = await listHarnessSessions({ includeArchived: false });
    const selected = normalizeDirectories(directories);
    const forms: FormRequest[] = [];
    for (const session of sessions) {
      const normalizedDirectory = normalizePath(session.directory);
      if (selected && (!normalizedDirectory || !selected.has(normalizedDirectory))) continue;
      rememberHarnessSession(session);
      for (const request of session.pendingRequests ?? []) {
        if (request.kind !== 'permission') forms.push(toFormRequest(session.id, request));
      }
    }
    return forms;
  } catch {
    return [];
  }
};

export const listPendingHarnessPermissionsForOpenCode = async (directories?: readonly string[]): Promise<PermissionRequest[]> => {
  if (!isHarnessIntegrationEnabled()) return [];
  try {
    const sessions = await listHarnessSessions({ includeArchived: false });
    const selected = normalizeDirectories(directories);
    const permissions: PermissionRequest[] = [];
    for (const session of sessions) {
      const normalizedDirectory = normalizePath(session.directory);
      if (selected && (!normalizedDirectory || !selected.has(normalizedDirectory))) continue;
      rememberHarnessSession(session);
      for (const request of session.pendingRequests ?? []) {
        if (request.kind === 'permission') permissions.push(toPermissionRequest(session.id, request));
      }
    }
    return permissions;
  } catch {
    return [];
  }
};

const normalizeDirectories = (directories?: readonly string[]): Set<string> | null => {
  if (!directories || directories.length === 0) return null;
  const normalized: string[] = [];
  for (const directory of directories) {
    const value = normalizePath(directory);
    if (value) normalized.push(value);
  }
  return new Set(normalized);
};

export const getHarnessActiveStatusesForOpenCode = async (directory?: string | null): Promise<Record<string, { type: 'busy' }>> => {
  if (!isHarnessIntegrationEnabled()) return {};
  try {
    const sessions = await listHarnessSessions({ includeArchived: false });
    const selected = directory ? normalizePath(directory) : null;
    const statuses: Record<string, { type: 'busy' }> = {};
    for (const session of sessions) {
      if (selected && normalizePath(session.directory) !== selected) continue;
      rememberHarnessSession(session);
      if (session.status === 'running') statuses[session.id] = { type: 'busy' };
    }
    return statuses;
  } catch {
    return {};
  }
};

