import React from 'react';
import { z } from 'zod';
import { useI18n, type Locale } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { locationOf } from '@/lib/locations/location';
import { useLeadModelChanges, useLeadOverviewSync, useSummaryVisibility } from '@/hooks/useLeadOverview';
import { squadOutcomeSchema } from '@/hooks/usePoolDetails';
import { retainSummary, summaryDeadline } from './leadPresentation';
import { createLeadReader, usePublishLeadRead } from '@/hooks/useLeadReader';
import { useLatestRef } from '@/hooks/useLatestRef';

type Props = { sessionId: string; directory: string; digestAt?: number; sent: number; recapVisible?: boolean; emptyRecap?: boolean; active?: boolean };

const error = z.enum(['unavailable', 'failed', 'trust']);
const records = z.object({
  pools: z.array(z.object({
    poolId: z.string(), revision: z.number(), goal: z.string(), state: z.string(), total: z.number(), done: z.number(), running: z.number(), blocked: z.number(), queued: z.number().optional(),
    issues: z.number().optional(), updatedAt: z.number().optional(),
    startedAt: z.number().optional(), tokens: z.number().optional(),
    title: z.string().optional(), summary: z.string().optional(), accepted: z.number().optional(), outcome: squadOutcomeSchema.optional(), closedAt: z.number().optional(),
    followUps: z.array(z.object({
      key: z.string(), title: z.string().optional(),
      followUp: z.object({ squadId: z.string(), key: z.string(), attempt: z.number(), findingId: z.string() }),
    })).optional(),
  })),
  decisions: z.array(z.object({
    id: z.string(), at: z.number(), topic: z.string(), decision: z.string(), reason: z.string().nullable(),
    authority: z.enum(['user', 'lead']), note: z.string().optional(), messageId: z.string().optional(),
    supersedes: z.string().optional(), supersededBy: z.string().optional(),
  })),
});
const historySchema = records.pick({ decisions: true }).extend({ nextBefore: z.number().nullable() });
const overviewSchema = records.extend({
  sessionId: z.string(), stale: z.boolean(), summary: z.string(), summaryAt: z.number().nullable(), summaryOutdated: z.boolean().optional(),
  refresh: z.object({ running: z.boolean(), needed: z.boolean(), nextAllowedAt: z.number().nullable(), error: error.nullable(),
    reason: z.enum(['not-configured', 'no-response']).optional() }),
  strategy: z.object({ enabled: z.boolean(), running: z.boolean(), error: error.nullable(), lastReviewAt: z.number().nullable(),
    reason: z.enum(['brief', 'delivery', 'no-response']).optional() }),
  nextBefore: z.number().nullable(),
});
type Overview = z.infer<typeof overviewSchema>;

async function read<T>(schema: z.ZodType<T>, sessionId: string, directory: string, action: 'lead.overview' | 'lead.refreshOverview' | 'lead.strategy', signal: AbortSignal, input?: { before: number } | { locale: Locale; enabled?: boolean }) {
  const response = await runtimeFetch('/api/openchamber/control', {
    method: 'POST', signal, directory, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, input: { sessionId, compact: true, ...input } }),
  });
  if (!response.ok) throw new Error(`Overview: ${response.status}`);
  return schema.parse(await response.json());
}

async function readOverview(sessionId: string, directory: string, action: 'lead.overview' | 'lead.refreshOverview' | 'lead.strategy', signal: AbortSignal, locale: Locale, input?: { enabled: boolean }) {
  const data = await read(overviewSchema, sessionId, directory, action, signal, { locale, ...input });
  if (data.sessionId !== sessionId) throw new Error('Unexpected lead');
  return data;
}

const useOverviewReader = createLeadReader<ReturnType<typeof useOverviewState>>();

export function useOverview(props: Props) {
  const { visible, summaryRef } = useSummaryVisibility(props.emptyRecap);
  const { recapVisible, sessionId, directory } = props;
  const inView = visible || (recapVisible === true && props.emptyRecap === true);
  const available = props.active !== false && !isVSCodeRuntime() && (recapVisible === undefined || (recapVisible && inView));
  const { reading, shared, showingSummary, publish } = useOverviewReader(sessionId, directory, available, inView);
  const local = useOverviewState(props, reading, showingSummary);
  usePublishLeadRead(reading, publish, local);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  return { ...shared ?? local, settingsOpen, setSettingsOpen, summaryRef };
}

function useOverviewState({ sessionId, directory, digestAt, sent }: Props, available: boolean, showingSummary: boolean) {
  const { locale } = useI18n();
  const summaryVisible = useLatestRef(showingSummary);
  const [data, setData] = React.useState<Overview>();
  const [busy, setBusy] = React.useState<'read' | 'refresh' | 'strategy' | 'older' | null>(available ? 'read' : null);
  const [failed, setFailed] = React.useState(false);
  const [deadline, setDeadline] = React.useState<number | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const explicit = React.useRef<Promise<void> | null>(null);
  const generation = React.useRef(0);
  const checkModel = React.useRef(true);
  const refresh = React.useRef<{ controller: AbortController; result: Promise<Overview> } | null>(null);
  const stopRefresh = React.useCallback(() => {
    refresh.current?.controller.abort();
    refresh.current = null;
  }, []);
  const execute = React.useCallback(async (input?: { enabled: boolean } | { before: number }) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const older = input && 'before' in input;
    const strategy = input && 'enabled' in input;
    let refreshing = false;
    if (input) setBusy(older ? 'older' : 'strategy');
    try {
      if (older) {
        const page = await read(historySchema, sessionId, directory, 'lead.overview', signal, input);
        if (signal.aborted) return;
        setFailed(false);
        setData((previous) => previous && ({ ...previous, decisions: [...previous.decisions, ...page.decisions], nextBefore: page.nextBefore }));
        return;
      }
      const page = await readOverview(sessionId, directory, strategy ? 'lead.strategy' : 'lead.overview', signal, locale, input);
      if (signal.aborted) return;
      setFailed(false);
      const publish = (response: Overview) => setData((previous) => {
        const next = retainSummary(previous, response);
        if (!previous || previous.sessionId !== next.sessionId || !next.nextBefore || previous.decisions.length <= next.decisions.length) return next;
        const index = previous.decisions.findIndex(({ id }) => id === next.decisions.at(-1)?.id);
        if (index === -1) return next;
        const replaced = new Map(next.decisions.map((item) => [item.supersedes, item.id]));
        const earlier = previous.decisions.slice(index + 1).map((item) =>
          replaced.has(item.id) ? { ...item, supersededBy: replaced.get(item.id) } : item);
        return { ...next, decisions: [...next.decisions, ...earlier], nextBefore: previous.nextBefore };
      });
      publish(page);
      const { running, needed } = page.refresh;
      const waitUntil = summaryDeadline(page, Date.now());
      setDeadline(waitUntil);
      if (!summaryVisible.current || document.hidden) return;
      const recheck = checkModel.current && page.refresh.error;
      checkModel.current = false;
      if (!(running || (!page.stale && needed && (waitUntil === null || recheck)))) return;
      setBusy('refresh');
      if (!refresh.current) {
        const controller = new AbortController();
        const result = readOverview(sessionId, directory, 'lead.refreshOverview', controller.signal, locale).finally(() => {
          if (refresh.current?.controller === controller) refresh.current = null;
        });
        refresh.current = { controller, result };
      }
      refreshing = true;
      void refresh.current.result.then(updated => {
        if (signal.aborted) return;
        publish(updated);
        setDeadline(summaryDeadline(updated, Date.now()));
      }).catch(() => {
        if (!signal.aborted) setFailed(true);
      }).finally(() => {
        if (!signal.aborted) setBusy(null);
      });
    } catch {
      if (!signal.aborted) {
        setFailed(true);
        const now = Date.now();
        if (!older) setDeadline((previous) => previous && previous > now ? previous : null);
      }
    } finally {
      if (!signal.aborted && !refreshing) setBusy(null);
    }
  }, [sessionId, directory, summaryVisible, locale]);
  const run = React.useCallback(async (input?: { enabled: boolean } | { before: number }) => {
    if (input) {
      const task = execute(input);
      explicit.current = task;
      try { await task; } finally { if (explicit.current === task) explicit.current = null; }
    } else {
      const epoch = generation.current;
      while (explicit.current) await explicit.current;
      if (!document.hidden && epoch === generation.current) await execute();
    }
  }, [execute]);
  const abort = React.useCallback(() => {
    generation.current++;
    request.current?.abort();
    request.current = null;
  }, []);
  const reload = useLeadOverviewSync({ sessionId, directory, digestAt, sent, showingSummary, deadline: showingSummary && !busy ? deadline : null, active: available }, run, abort, stopRefresh);
  const changed = React.useCallback(() => {
    checkModel.current = true;
    reload();
  }, [reload]);
  useLeadModelChanges(available && showingSummary && !!data?.refresh.needed && !!data.refresh.error && locationOf(directory).kind === 'local', changed);
  return React.useMemo(() => ({ data, busy, failed, reload: () => {
    if (!data) {
      setFailed(false);
      setBusy('read');
    }
    reload();
  }, run }), [data, busy, failed, reload, run]);
}

export type OverviewState = ReturnType<typeof useOverview>;
