import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import {
  GUEST_TRACKER_CURSOR_MAX,
  GUEST_TRACKER_ID_MAX,
  GUEST_TRACKER_QUERY_MAX,
  GUEST_TRACKER_STATE_MAX,
} from './contract.ts';
import type { GuestMessage, HostResultPayload } from './contract.ts';
import { HostRequestError } from './host-errors.ts';
import { TRACKER_PROVIDER_FIELD_LABEL_MAX, TRACKER_PROVIDER_FIELD_VALUE_MAX, TRACKER_PROVIDER_FIELDS_MAX, TRACKER_PROVIDER_LIST_MAX } from './tracker-provider-items.ts';

export type GuestTrackerProviderId = string;
export type GuestTrackerStateCategory = 'triage' | 'backlog' | 'todo' | 'in-progress' | 'done' | 'canceled';
export type GuestTrackerPriority = 'none' | 'urgent' | 'high' | 'medium' | 'low';

export type GuestTrackerPerson = { name: string | null; avatarUrl: string | null };
export type GuestTrackerItemState = { id: string | null; name: string; category: GuestTrackerStateCategory | null };
export type GuestTrackerContainer = {
  id: string;
  key: string | null;
  name: string;
  kind?: 'project' | 'board' | 'sprint';
  parent?: { id: string; key: string | null; name: string } | null;
};
export type GuestTrackerField = { id: string; label: string; value: string };
export type GuestTrackerLabel = { id: string; name: string; color: string | null };
export type GuestTrackerProgress = { total: number; done: number; more: boolean };

export type GuestTrackerItemSummary = {
  provider: GuestTrackerProviderId;
  id: string;
  identifier: string;
  title: string;
  url: string;
  state: GuestTrackerItemState | null;
  priority?: GuestTrackerPriority | null;
  labels?: GuestTrackerLabel[];
  fields?: GuestTrackerField[];
  assignee?: GuestTrackerPerson | null;
  container?: GuestTrackerContainer | null;
  parent?: GuestTrackerItemSummary | null;
  progress?: GuestTrackerProgress | null;
  updatedAt?: string | null;
};

export type GuestTrackerComment = { id: string; body: string; createdAt: string | null; author: GuestTrackerPerson | null };

export type GuestTrackerItem = GuestTrackerItemSummary & {
  description?: string | null;
  comments?: GuestTrackerComment[];
  children?: GuestTrackerItemSummary[];
  childrenMore?: boolean;
};

export type GuestTrackerPeopleFilter = 'any' | 'me' | 'created';
export type GuestTrackerPriorityFilter = 'all' | GuestTrackerPriority;

export type GuestTrackerListOptions = {
  query?: string;
  cursor?: string;
  state?: string;
  people?: GuestTrackerPeopleFilter;
  priority?: GuestTrackerPriorityFilter;
  containerId?: string | null;
};

export type GuestTrackerFilterOptions = {
  name: string;
  stateFilters: string[];
  people: boolean;
  priority: boolean;
};

export type GuestTrackerListResult =
  | { connected: false }
  | { connected: true; items: GuestTrackerItemSummary[]; cursor: string | null; hasMore: boolean };

export type GuestTrackerItemResult = { connected: false } | { connected: true; item: GuestTrackerItem | null };

export type GuestTrackerRequest =
  | { op: 'list'; options?: GuestTrackerListOptions }
  | { op: 'get'; id: string }
  | { op: 'filters' };

export type GuestTrackerResult =
  | { op: 'list'; result: GuestTrackerListResult }
  | { op: 'get'; result: GuestTrackerItemResult }
  | { op: 'filters'; result: GuestTrackerFilterOptions };

export type GuestTrackerMessage = {
  channel: typeof OPENCHAMBER_SDK_CHANNEL;
  v: typeof OPENCHAMBER_SDK_API_VERSION;
  type: 'tracker';
  id: string;
  payload: GuestTrackerRequest;
};

const isPeopleFilter = (value: string): value is GuestTrackerPeopleFilter => (
  value === 'any' || value === 'me' || value === 'created'
);

const isPriorityFilter = (value: string): value is GuestTrackerPriorityFilter => (
  value === 'all' || value === 'none' || value === 'urgent' || value === 'high' || value === 'medium' || value === 'low'
);

const readTrackerText = (value: string, maximum: number, label: string): string => {
  const text = value.trim();
  if (!text || text.length > maximum) {
    throw new HostRequestError('HOST_REJECTED', `${label} must contain 1 to ${maximum} characters.`);
  }
  return text;
};

const readOptionalText = (value: string | undefined, maximum: number, label: string): string | undefined => (
  value === undefined ? undefined : readTrackerText(value, maximum, label)
);

const clampListOptions = (options: GuestTrackerListOptions): GuestTrackerListOptions => {
  const clamped: GuestTrackerListOptions = {};
  const query = readOptionalText(options.query, GUEST_TRACKER_QUERY_MAX, 'Query');
  if (query !== undefined) clamped.query = query;
  const cursor = readOptionalText(options.cursor, GUEST_TRACKER_CURSOR_MAX, 'Cursor');
  if (cursor !== undefined) clamped.cursor = cursor;
  const state = readOptionalText(options.state, GUEST_TRACKER_STATE_MAX, 'State filter');
  if (state !== undefined) clamped.state = state;
  if (options.people !== undefined) {
    if (!isPeopleFilter(options.people)) throw new HostRequestError('HOST_REJECTED', `Unknown people filter: ${String(options.people)}`);
    clamped.people = options.people;
  }
  if (options.priority !== undefined) {
    if (!isPriorityFilter(options.priority)) throw new HostRequestError('HOST_REJECTED', `Unknown priority filter: ${String(options.priority)}`);
    clamped.priority = options.priority;
  }
  if (options.containerId === null) clamped.containerId = null;
  else if (options.containerId !== undefined) clamped.containerId = readTrackerText(options.containerId, GUEST_TRACKER_ID_MAX, 'Container id');
  return clamped;
};

const isTrackerCategory = (value: string): boolean => (
  value === 'triage' || value === 'backlog' || value === 'todo' || value === 'in-progress' || value === 'done' || value === 'canceled'
);
const isTrackerPriority = (value: string): boolean => (
  value === 'none' || value === 'urgent' || value === 'high' || value === 'medium' || value === 'low'
);
const isTrackerContainerKind = (value: string): boolean => value === 'project' || value === 'board' || value === 'sprint';

const isText = (value: string, maximum: number): boolean => String(value) === value && value.length >= 1 && value.length <= maximum;
const isBoundedText = (value: string, maximum: number): boolean => String(value) === value && value.length <= maximum;
const isNullableText = (value: string | null | undefined, maximum: number): boolean => (
  value === null || value === undefined || isBoundedText(value, maximum)
);
const isUrl = (value: string): boolean => isText(value, 2_048) && /^https?:\/\//i.test(value) && URL.canParse(value);

const isTrackerPerson = (person: GuestTrackerPerson): boolean => (
  Object(person) === person && !Array.isArray(person) && isNullableText(person.name, 256) && isNullableText(person.avatarUrl, 2_048)
);

const isTrackerState = (state: GuestTrackerItemState): boolean => (
  Object(state) === state && !Array.isArray(state)
  && (state.id === null || isText(state.id, 1_024))
  && isBoundedText(state.name, 256)
  && (state.category === null || isTrackerCategory(state.category))
);

const isTrackerLabel = (label: GuestTrackerLabel): boolean => (
  Object(label) === label && !Array.isArray(label) && isText(label.id, 1_024) && isText(label.name, 256) && isNullableText(label.color, 32)
);

const isTrackerField = (field: GuestTrackerField): boolean => (
  Object(field) === field && !Array.isArray(field)
  && isText(field.id, 1_024)
  && isText(field.label, TRACKER_PROVIDER_FIELD_LABEL_MAX)
  && isBoundedText(field.value, TRACKER_PROVIDER_FIELD_VALUE_MAX)
);

const isTrackerProgress = (progress: GuestTrackerProgress): boolean => (
  Object(progress) === progress && !Array.isArray(progress)
  && Number.isInteger(progress.total) && progress.total >= 0
  && Number.isInteger(progress.done) && progress.done >= 0
  && (progress.more === true || progress.more === false)
);

const isTrackerContainerParent = (parent: { id: string; key: string | null; name: string }): boolean => (
  Object(parent) === parent && !Array.isArray(parent) && isText(parent.id, 1_024) && isNullableText(parent.key, 64) && isText(parent.name, 256)
);

const isTrackerContainer = (container: GuestTrackerContainer): boolean => (
  Object(container) === container && !Array.isArray(container)
  && isText(container.id, 1_024)
  && isNullableText(container.key, 64)
  && isText(container.name, 256)
  && (container.kind === undefined || isTrackerContainerKind(container.kind))
  && (container.parent === undefined || container.parent === null || isTrackerContainerParent(container.parent))
);

const isTrackerItemSummary = (item: GuestTrackerItemSummary): boolean => (
  Object(item) === item && !Array.isArray(item)
  && isText(item.provider, 256)
  && isText(item.id, 1_024)
  && isText(item.identifier, 128)
  && isBoundedText(item.title, 4_096)
  && isUrl(item.url)
  && (item.state === null || isTrackerState(item.state))
  && (item.priority === undefined || item.priority === null || isTrackerPriority(item.priority))
  && (item.labels === undefined || (Array.isArray(item.labels) && item.labels.length <= TRACKER_PROVIDER_LIST_MAX && item.labels.every(isTrackerLabel)))
  && (item.fields === undefined || (Array.isArray(item.fields) && item.fields.length <= TRACKER_PROVIDER_FIELDS_MAX && item.fields.every(isTrackerField)))
  && (item.assignee === undefined || item.assignee === null || isTrackerPerson(item.assignee))
  && (item.container === undefined || item.container === null || isTrackerContainer(item.container))
  && (item.progress === undefined || item.progress === null || isTrackerProgress(item.progress))
  && isNullableText(item.updatedAt, 64)
  && (item.parent === undefined || item.parent === null || isTrackerItemSummary(item.parent))
);

const isTrackerComment = (comment: GuestTrackerComment): boolean => (
  Object(comment) === comment && !Array.isArray(comment)
  && isText(comment.id, 1_024)
  && isBoundedText(comment.body, 65_536)
  && isNullableText(comment.createdAt, 64)
  && (comment.author === null || isTrackerPerson(comment.author))
);

const isTrackerItem = (item: GuestTrackerItem): boolean => (
  isTrackerItemSummary(item)
  && isNullableText(item.description, 262_144)
  && (item.comments === undefined || (Array.isArray(item.comments) && item.comments.length <= TRACKER_PROVIDER_LIST_MAX && item.comments.every(isTrackerComment)))
  && (item.children === undefined || (Array.isArray(item.children) && item.children.length <= TRACKER_PROVIDER_LIST_MAX && item.children.every(isTrackerItemSummary)))
  && (item.childrenMore === undefined || item.childrenMore === true || item.childrenMore === false)
);

const isTrackerListResult = (result: GuestTrackerListResult): boolean => {
  if (Object(result) !== result || Array.isArray(result)) return false;
  if (result.connected === false) return true;
  return result.connected === true
    && Array.isArray(result.items)
    && result.items.length <= TRACKER_PROVIDER_LIST_MAX
    && result.items.every(isTrackerItemSummary)
    && isNullableText(result.cursor, GUEST_TRACKER_CURSOR_MAX)
    && (result.hasMore === true || result.hasMore === false);
};

const isTrackerItemResult = (result: GuestTrackerItemResult): boolean => {
  if (Object(result) !== result || Array.isArray(result)) return false;
  if (result.connected === false) return true;
  return result.connected === true && (result.item === null || isTrackerItem(result.item));
};

const isTrackerFilterOptions = (result: GuestTrackerFilterOptions): boolean => (
  Object(result) === result && !Array.isArray(result)
  && isText(result.name, 256)
  && Array.isArray(result.stateFilters)
  && result.stateFilters.length <= GUEST_TRACKER_STATE_MAX
  && result.stateFilters.every((state) => isText(state, GUEST_TRACKER_STATE_MAX))
  && (result.people === true || result.people === false)
  && (result.priority === true || result.priority === false)
);

export const isGuestTrackerResult = (
  value: HostResultPayload | undefined,
  op?: GuestTrackerRequest['op'],
): value is GuestTrackerResult => {
  if (!value || !('op' in value) || !('result' in value) || (op !== undefined && value.op !== op)) return false;
  if (value.op === 'list') return isTrackerListResult(value.result);
  if (value.op === 'get') return isTrackerItemResult(value.result);
  if (value.op === 'filters') return isTrackerFilterOptions(value.result);
  return false;
};

export type GuestTrackerClient = {
  list: (options?: GuestTrackerListOptions) => Promise<GuestTrackerListResult>;
  get: (id: string) => Promise<GuestTrackerItemResult>;
  filters: () => Promise<GuestTrackerFilterOptions>;
};

export const createGuestTrackerReadClient = ({
  envelope,
  nextId,
  send,
}: {
  envelope: Pick<GuestMessage, 'channel' | 'v'>;
  nextId: () => string;
  send: (message: GuestTrackerMessage) => Promise<HostResultPayload | undefined>;
}): GuestTrackerClient => {
  const call = async (payload: GuestTrackerRequest): Promise<GuestTrackerResult> => {
    const answer = await send({ ...envelope, type: 'tracker', id: nextId(), payload });
    if (!isGuestTrackerResult(answer, payload.op)) {
      throw new HostRequestError('HOST_REJECTED', 'Host did not return tracker data.');
    }
    return answer;
  };
  return {
    list: async (options = {}) => {
      const answer = await call({ op: 'list', options: clampListOptions(options) });
      if (answer.op !== 'list') throw new HostRequestError('HOST_REJECTED', 'Host did not return tracker items.');
      return answer.result;
    },
    get: async (id) => {
      const answer = await call({ op: 'get', id: readTrackerText(id, GUEST_TRACKER_ID_MAX, 'Item id') });
      if (answer.op !== 'get') throw new HostRequestError('HOST_REJECTED', 'Host did not return the tracker item.');
      return answer.result;
    },
    filters: async () => {
      const answer = await call({ op: 'filters' });
      if (answer.op !== 'filters') throw new HostRequestError('HOST_REJECTED', 'Host did not return tracker filters.');
      return answer.result;
    },
  };
};
