import { z } from 'zod';
import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import * as limits from './contracts.js';
import type * as Inputs from '../../../contracts/lib/project-context/stored-inputs.js';
import type { NoteOrigin, PlanSessions, ProjectNote, ProjectTodo, StoredPlan } from '../../../contracts/lib/project-context/contracts.js';

export const optionalTextInput = z.string().optional();
export const completedInput = z.boolean();
export const planIdInput = z.string().trim().min(1).nullable().optional();
export const dependsOnInput = z.array(z.string().trim().min(1)).optional();
export const clampLength: typeof Inputs.clampLength = (text, max) => text.length > max ? text.slice(0, max) : text;
const bounds = {
  notes: limits.PROJECT_NOTE_MAX_ITEMS, note: limits.PROJECT_NOTE_BODY_MAX_LENGTH,
  plans: limits.PROJECT_PLAN_MAX_ITEMS, title: limits.PROJECT_PLAN_TITLE_MAX_LENGTH, pattern: limits.PLAN_FILE_PATTERN,
  todos: limits.PROJECT_TODO_MAX_ITEMS, todo: limits.PROJECT_TODO_TEXT_MAX_LENGTH,
};
type Rows = { notes: ProjectNote[]; todos: ProjectTodo[]; plans: StoredPlan[] };
type Timestamped = Pick<ProjectNote, 'createdAt'>;
const newest = (a: Timestamped, b: Timestamped) => b.createdAt - a.createdAt;
const rows = binding<<K extends keyof Rows>(kind: K, input: z.input<typeof Inputs.notesInput>[0], now: number, config: typeof bounds,
  compare: typeof newest) => Rows[K]>('spaces.contextInputs');
const origin = binding<(input: z.input<typeof Inputs.noteOriginInput>) => NoteOrigin | null>('spaces.contextOrigin');
const sessions = binding<(input: z.input<typeof Inputs.planSessionsInput>, max: number) => PlanSessions>('spaces.contextSessions');
const tuple = z.tuple([z.unknown(), z.number()]);
export const notesInput = tuple.transform(([value, now]) => rows('notes', value, now, bounds, newest));
export const todosInput = tuple.transform(([value, now]) => rows('todos', value, now, bounds, newest));
export const planLinksInput = tuple.transform(([value, now]) => rows('plans', value, now, bounds, newest));
export const noteOriginInput = z.unknown().transform(value => origin(value));
export const planSessionsInput = z.unknown().transform(value => sessions(value, bounds.plans));
export const planTitleInput = z.unknown().transform(value => clampLength(asNonEmptyString(value) ?? '', bounds.title));

export const withoutKey: typeof Inputs.withoutKey = (record, key) => {
  if (!Object.hasOwn(record, key)) return record;
  const copy = { ...record };
  delete copy[key];
  return copy;
};
export const withLinks: typeof Inputs.withLinks = (record, { planId, dependsOn }) => {
  const copy: typeof record & { planId?: string; dependsOn?: string[] } = record;
  const linked = planId === undefined ? copy : planId === null ? withoutKey(copy, 'planId') : { ...copy, planId };
  if (dependsOn === undefined) return linked;
  return dependsOn.length ? { ...linked, dependsOn } : withoutKey(linked, 'dependsOn');
};
const remove = binding<(...args: [...Parameters<typeof Inputs.withoutRemovedDependencies>, typeof withLinks]) =>
  ProjectTodo[]>('spaces.contextRemoveDeps');
export const withoutRemovedDependencies: typeof Inputs.withoutRemovedDependencies = (previous, next) => remove(previous, next, withLinks);
export const withPlanUnlinked: typeof Inputs.withPlanUnlinked = (context, planId) => {
  const linked = (item: Pick<ProjectTodo, 'planId'>) => item.planId === planId;
  if (!context.notes.some(linked) && !context.todos.some(linked)) return context;
  const notes = context.notes.map(note => linked(note) ? withLinks(note, { planId: null }) : note);
  const todos = context.todos.map(todo => linked(todo) ? withLinks(todo, { planId: null, dependsOn: [] }) : todo);
  return { ...context, notes, todos };
};
export const slugifyPlanTitle = binding<typeof Inputs.slugifyPlanTitle>('spaces.contextSlug');
export const parsePlanMarkdown: typeof Inputs.parsePlanMarkdown = raw => {
  const text = raw.replace(/\r\n?/g, '\n');
  const heading = /^\s*#\s+(.+?)\s*(?:\n+|$)/.exec(text);
  const first = heading ? heading[1] : text.trim().split('\n', 1)[0]?.trim().replace(/^#+\s*/, '');
  const body = heading ? text.slice(heading[0].length).replace(/^\n+/, '') : text.trim();
  return { title: planTitleInput.parse(first) || 'Plan', body };
};
export const formatPlanMarkdown: typeof Inputs.formatPlanMarkdown = (title, body) => {
  const header = `# ${planTitleInput.parse(title) || 'Plan'}\n`;
  return body.trim() ? `${header}\n${body.trim()}` : header;
};
