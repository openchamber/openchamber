import type { GuestRequest, GuestStatusActionEvent, GuestStatusView } from '@openchamber/sdk';
import { guestStatusViewSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { proxyGuestServiceRequest } from './service';

export type GuestStatusViewFailure = 'unreachable' | 'invalid';

export type GuestStatusViewRead =
  | { ok: true; view: GuestStatusView }
  | { ok: false; failure: GuestStatusViewFailure };

export type GuestStatusServiceCall = typeof proxyGuestServiceRequest;

type GuestStatusActionResult =
  | { ok: true }
  | { ok: false; message: string | null };

const actionFailureSchema = z.object({ message: z.string().trim().min(1).max(300) });

type GuestStatusContext = {
  directory: string | null;
  sessionId: string | null;
  locale: string;
};

const encodeTrailingSpaceBeforeTrim = (query: string): string =>
  query.replace(/\s+$/u, (tail) => tail.replace(/[^\t\n\r]/gu, encodeURIComponent));

const withoutSessionParameter = (path: string): string => {
  const queryStart = path.indexOf('?');
  const fragmentStart = path.indexOf('#');
  if (queryStart === -1 || (fragmentStart !== -1 && fragmentStart < queryStart)) return path;
  const queryEnd = fragmentStart === -1 ? path.length : fragmentStart;
  const fields = path.slice(queryStart + 1, queryEnd).split('&');
  const kept = fields.filter((field) => !new URLSearchParams(`?${field.replace(/[\t\n\r]/g, '')}`).has('sessionId'));
  if (kept.length === fields.length) return path;
  const joined = kept.join('&');
  const query = kept.length > 0 ? `?${queryEnd === path.length ? encodeTrailingSpaceBeforeTrim(joined) : joined}` : '';
  return `${path.slice(0, queryStart)}${query}${path.slice(queryEnd)}`;
};

const sourceRequest = (path: string, { directory, sessionId, locale }: GuestStatusContext, extra: Pick<GuestRequest, 'method' | 'body'>): GuestRequest => {
  const query: NonNullable<GuestRequest['query']> = { locale };
  if (directory) query.directory = directory;
  if (sessionId) query.sessionId = sessionId;
  return { ...extra, path: sessionId ? path : withoutSessionParameter(path), query };
};

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

const parseView = (body: string): GuestStatusView | null => {
  try {
    const parsed = guestStatusViewSchema.safeParse(JSON.parse(body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const postGuestStatusAction = async (
  guestId: string,
  path: string,
  context: GuestStatusContext,
  event: GuestStatusActionEvent,
  send: GuestStatusServiceCall = proxyGuestServiceRequest,
): Promise<GuestStatusActionResult> => {
  const answer = await send(guestId, sourceRequest(path, context, {
    method: 'POST',
    body: JSON.stringify(event),
  }));
  if (!answer.ok) return { ok: false, message: null };
  if (isSuccess(answer.result.status)) return { ok: true };
  try {
    const parsed = actionFailureSchema.safeParse(JSON.parse(answer.result.body));
    return { ok: false, message: parsed.success ? parsed.data.message : null };
  } catch {
    return { ok: false, message: null };
  }
};

export const createGuestStatusViewReader = (
  guestId: string,
  path: string,
  context: GuestStatusContext,
  read: GuestStatusServiceCall = proxyGuestServiceRequest,
): (() => Promise<GuestStatusViewRead>) => {
  let lastBody: string | null = null;
  let lastView: GuestStatusView | null = null;
  let lastRows = new Map<string, { json: string; row: GuestStatusView['rows'][number] }>();
  let lastControlsJson = 'null';
  return async () => {
    const answer = await read(guestId, sourceRequest(path, context, { method: 'GET' }));
    if (!answer.ok || !isSuccess(answer.result.status)) return { ok: false, failure: 'unreachable' };
    if (lastView && answer.result.body === lastBody) return { ok: true, view: lastView };
    const parsed = parseView(answer.result.body);
    if (!parsed) return { ok: false, failure: 'invalid' };
    const rows = new Map<string, { json: string; row: GuestStatusView['rows'][number] }>();
    const controlsJson = JSON.stringify(parsed.controls ?? null);
    const controls = lastView && controlsJson === lastControlsJson ? lastView.controls : parsed.controls;
    const view: GuestStatusView = {
      ...parsed,
      rows: parsed.rows.map((row) => {
        const json = JSON.stringify(row);
        const previous = lastRows.get(row.id);
        const kept = previous && previous.json === json ? previous.row : row;
        rows.set(row.id, { json, row: kept });
        return kept;
      }),
      controls,
    };
    lastBody = answer.result.body;
    lastControlsJson = controlsJson;
    lastView = view;
    lastRows = rows;
    return { ok: true, view };
  };
};

export type StatusViewVisibility = {
  isHidden: () => boolean;
  onVisible: (listener: () => void) => () => void;
};

const documentVisibility = (): StatusViewVisibility => ({
  isHidden: () => document.visibilityState === 'hidden',
  onVisible: (listener) => {
    const handle = () => {
      if (document.visibilityState !== 'hidden') listener();
    };
    document.addEventListener('visibilitychange', handle);
    return () => document.removeEventListener('visibilitychange', handle);
  },
});

export type StatusViewPoller = {
  refresh: () => Promise<void>;
  stop: () => void;
};

type StatusViewPolling = {
  read: () => Promise<GuestStatusViewRead>;
  interval: number;
  onRead: (result: GuestStatusViewRead) => void;
  visibility?: StatusViewVisibility;
  schedule?: (callback: () => void, delay: number) => number;
  cancel?: (id: number) => void;
};

export const startStatusViewPolling = ({
  read,
  interval,
  onRead,
  visibility = documentVisibility(),
  schedule = (callback, delay) => window.setTimeout(callback, delay),
  cancel = (id) => window.clearTimeout(id),
}: StatusViewPolling): StatusViewPoller => {
  let stopped = false;
  let running = false;
  let again = false;
  let timer: number | null = null;
  let started = 0;
  let waiters: Array<{ from: number; resolve: () => void }> = [];

  const release = (delivered: number): void => {
    const ready = waiters.filter((waiter) => waiter.from <= delivered);
    waiters = waiters.filter((waiter) => waiter.from > delivered);
    for (const waiter of ready) waiter.resolve();
  };

  const tick = async (): Promise<void> => {
    timer = null;
    if (stopped || visibility.isHidden()) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    started += 1;
    const number = started;
    const result = await read();
    running = false;
    if (stopped) return;
    onRead(result);
    release(number);
    if (again) {
      again = false;
      void tick();
      return;
    }
    timer = schedule(() => { void tick(); }, interval);
  };

  const unsubscribe = visibility.onVisible(() => {
    if (!running && timer === null) void tick();
  });
  void tick();

  return {
    refresh: () => {
      if (stopped) return Promise.resolve();
      const fresh = new Promise<void>((resolve) => { waiters.push({ from: started + 1, resolve }); });
      if (timer !== null) {
        cancel(timer);
        timer = null;
      }
      void tick();
      return fresh;
    },
    stop: () => {
      stopped = true;
      if (timer !== null) cancel(timer);
      unsubscribe();
      release(Number.POSITIVE_INFINITY);
    },
  };
};
