import { z } from 'zod';
import { asNonEmptyString } from '../shared/guards.js';
import type { PlanLinks, NoteOrigin, PlanSessions, ProjectNote, ProjectTodo, StoredContext, StoredPlan } from './contracts.js';
import {
  isNoteInput, isTodoInput, isPlanInput, isOriginInput, isSessionInput, isSessionMapInput, isText, isTimestamp, isNoteSource, PROJECT_NOTE_BODY_MAX_LENGTH, PROJECT_NOTE_MAX_ITEMS, PROJECT_TODO_TEXT_MAX_LENGTH, PROJECT_PLAN_TITLE_MAX_LENGTH, PROJECT_TODO_MAX_ITEMS, PROJECT_PLAN_MAX_ITEMS, PLAN_FILE_PATTERN,
} from './contracts.js';

export const withoutKey = <T extends object>(record: T, key: keyof T): T => {
  if (!Object.prototype.hasOwnProperty.call(record, key)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

export const withLinks = <T extends object>(record: T, { planId, dependsOn }: { planId?: string | null | undefined; dependsOn?: string[] | undefined }): T & PlanLinks => {
  let next: T & PlanLinks = record;
  if (planId !== undefined) next = planId === null ? withoutKey(next, 'planId') : { ...next, planId };
  if (dependsOn !== undefined) next = dependsOn.length ? { ...next, dependsOn } : withoutKey(next, 'dependsOn');
  return next;
};

export const withoutRemovedDependencies = (previous: ProjectTodo[], next: ProjectTodo[]) => {
  const kept = new Set(next.map((todo) => todo.id));
  const removed = new Set(previous.map((todo) => todo.id).filter((id) => !kept.has(id)));
  if (removed.size === 0) return next;
  return next.map((todo) => (todo.dependsOn?.some((id) => removed.has(id))
    ? withLinks(todo, { dependsOn: todo.dependsOn.filter((id) => !removed.has(id)) })
    : todo));
};

export const withPlanUnlinked = <T extends StoredContext>(context: T, planId: string): T => {
  const linked = (entry: Pick<PlanLinks, 'planId'>) => entry.planId === planId;
  if (![...context.notes, ...context.todos].some(linked)) return context;
  return {
    ...context,
    notes: context.notes.map((note) => (linked(note) ? withLinks(note, { planId: null }) : note)),
    todos: context.todos.map((todo) => (linked(todo) ? withLinks(todo, { planId: null, dependsOn: [] }) : todo)),
  };
};

export const optionalTextInput = z.string().optional();
export const completedInput = z.boolean();
export const planIdInput = z.string().trim().min(1).nullable().optional();
export const dependsOnInput = z.array(z.string().trim().min(1)).optional();

export const clampLength = (value: string, maxLength: number) => value.length > maxLength ? value.slice(0, maxLength) : value;

export const noteOriginInput = z.unknown().transform((value): NoteOrigin | null => {
  if (!isOriginInput(value)) return null;
  const sessionId = asNonEmptyString(value.sessionId);
  const messageId = asNonEmptyString(value.messageId);
  if (!sessionId) return null;
  return messageId ? { sessionId, messageId } : { sessionId };
});

export const notesInput = z.tuple([z.unknown(), z.number()]).transform(([value, now]): ProjectNote[] => {
  if (isText(value)) {
    const body = clampLength(value, PROJECT_NOTE_BODY_MAX_LENGTH).trim();
    if (!body) return [];
    return [{
      id: `note_legacy_${now}`,
      body,
      createdAt: now,
      updatedAt: now,
      source: 'manual',
      pinned: false,
    }];
  }

  if (!Array.isArray(value)) return [];

  const result: ProjectNote[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (result.length >= PROJECT_NOTE_MAX_ITEMS) break;
    if (!isNoteInput(entry)) continue;
    const id = asNonEmptyString(entry.id);
    const body = clampLength(isText(entry.body) ? entry.body : '', PROJECT_NOTE_BODY_MAX_LENGTH).trim();
    if (!id || !body || seen.has(id)) continue;
    seen.add(id);

    const createdAt = isTimestamp(entry.createdAt) ? entry.createdAt : now;
    const origin = noteOriginInput.parse(entry.origin);
    const note: ProjectNote = {
      id,
      body,
      createdAt,
      updatedAt: isTimestamp(entry.updatedAt) ? entry.updatedAt : createdAt,
      source: isNoteSource(entry.source) ? entry.source : 'manual',
      pinned: entry.pinned === true,
    };
    if (origin) note.origin = origin;
    result.push(withLinks(note, { planId: asNonEmptyString(entry.planId) }));
  }

  return result.sort((a, b) => b.createdAt - a.createdAt);
});

export const todosInput = z.tuple([z.unknown(), z.number()]).transform(([value, now]): ProjectTodo[] => {
  if (!Array.isArray(value)) return [];
  const result: ProjectTodo[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (result.length >= PROJECT_TODO_MAX_ITEMS) break;
    if (!isTodoInput(entry)) continue;
    const id = asNonEmptyString(entry.id);
    const text = clampLength(asNonEmptyString(entry.text) || '', PROJECT_TODO_TEXT_MAX_LENGTH);
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);
    const dependsOn = Array.isArray(entry.dependsOn)
      ? [...new Set(entry.dependsOn.map(asNonEmptyString).filter((id) => id !== null))]
      : [];
    result.push(withLinks({
      id,
      text,
      completed: entry.completed === true,
      createdAt: isTimestamp(entry.createdAt) ? entry.createdAt : now,
    }, { planId: asNonEmptyString(entry.planId), dependsOn }));
  }
  return result;
});

export const planTitleInput = z.unknown().transform((value) => clampLength(asNonEmptyString(value) || '', PROJECT_PLAN_TITLE_MAX_LENGTH));

const PLAN_HEADING = /^\s*#\s+(\S(?:.*\S)?)\s*(?:\n+|$)/;
const PLAN_HEADING_MARK = /^\s*#(\s*)/;

const readPlanHeading = (text: string): { title: string; end: number } | null => {
  const heading = PLAN_HEADING.exec(text);
  if (heading) return { title: heading[1] ?? '', end: heading[0].length };
  const mark = PLAN_HEADING_MARK.exec(text);
  if (!mark) return null;
  const blank = mark[1] ?? '';
  const used = mark[0].length === text.length ? blank.length : blank.lastIndexOf('\n') + 1;
  if (!/./.test(blank.slice(1, used))) return null;
  return { title: '', end: mark[0].length - blank.length + used };
};

export const parsePlanMarkdown = (raw: string) => {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const heading = readPlanHeading(normalized);
  if (heading) {
    return {
      title: planTitleInput.parse(heading.title) || 'Plan',
      body: normalized.slice(heading.end).replace(/^\n+/, ''),
    };
  }
  const firstLine = normalized.split('\n').map((line) => line.trim()).find(Boolean) || 'Plan';
  return {
    title: planTitleInput.parse(firstLine.replace(/^#+\s*/, '')) || 'Plan',
    body: normalized.trim(),
  };
};

export const formatPlanMarkdown = (title: string, body: string) => {
  const normalizedTitle = planTitleInput.parse(title) || 'Plan';
  const normalizedBody = body.trim();
  return normalizedBody ? `# ${normalizedTitle}\n\n${normalizedBody}` : `# ${normalizedTitle}\n`;
};

export const slugifyPlanTitle = (value: string) => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[`*_#>[\](){}.!?,:;"']/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'plan';
};

export const planLinksInput = z.tuple([z.unknown(), z.number()]).transform(([value, now]): StoredPlan[] => {
  if (!Array.isArray(value)) return [];
  const result: StoredPlan[] = [];
  const seenIds = new Set<string>();
  const seenFiles = new Set<string>();
  for (const entry of value) {
    if (result.length >= PROJECT_PLAN_MAX_ITEMS) break;
    if (!isPlanInput(entry)) continue;
    const id = asNonEmptyString(entry.id);
    const file = asNonEmptyString(entry.file);
    if (!id || !file || !PLAN_FILE_PATTERN.test(file)) continue;
    const shared = entry.shared === true;
    const fileKey = `${shared ? 'shared' : 'personal'}/${file}`;
    if (seenIds.has(id) || seenFiles.has(fileKey)) continue;
    seenIds.add(id);
    seenFiles.add(fileKey);
    const plan: StoredPlan = {
      id,
      file,
      title: planTitleInput.parse(entry.title) || 'Plan',
      createdAt: isTimestamp(entry.createdAt) ? entry.createdAt : now,
      pinned: entry.pinned === true,
      shared,
    };
    if (isTimestamp(entry.updatedAt)) plan.updatedAt = entry.updatedAt;
    result.push(plan);
  }
  return result.sort((a, b) => b.createdAt - a.createdAt);
});

export const planSessionsInput = z.unknown().transform((value): PlanSessions => {
  if (!isSessionMapInput(value)) return {};
  const result: PlanSessions = {};
  const entries: [string, unknown][] = Object.entries(value);
  for (const [planId, entry] of entries.slice(0, PROJECT_PLAN_MAX_ITEMS)) {
    if (!asNonEmptyString(planId) || !isSessionInput(entry)) continue;
    const sessionId = asNonEmptyString(entry.sessionId);
    if (!sessionId) continue;
    result[planId] = {
      sessionId,
      linkedAt: isTimestamp(entry.linkedAt) ? entry.linkedAt : 0,
    };
  }
  return result;
});
