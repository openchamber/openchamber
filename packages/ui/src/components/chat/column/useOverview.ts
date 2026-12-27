import React from 'react';
import { z } from 'zod';
import { useI18n, type Locale } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useLeadOverviewSync, useSelectedDirection } from '@/hooks/useLeadOverview';
import { squadOutcomeSchema } from '@/hooks/usePoolDetails';
import { retainSummary, summaryDeadline } from './leadPresentation';

type Props = { sessionId: string; directory: string; digestAt?: number; sent: number; agents: boolean };

const error = z.enum(['unavailable', 'failed', 'trust']).nullable();
const coverage = z.enum(['complete', 'partial', 'unknown']);
const statsSchema = z.object({
  gaps: z.object({
    indexIncomplete: z.boolean(), leadMissing: z.boolean(), missingLinks: z.number(),
    unknownActive: z.number(), unknownRemoteActive: z.number(), missingTime: z.number(),
    missingTokens: z.number(), missingCost: z.number(), usageSessions: z.number(),
    cacheReadTokens: z.number().nullable().optional(), missingCacheRead: z.number().optional(), zeroCostSessions: z.number().optional(),
  }).optional(),
  agents: z.number(), activeAgents: z.number(), activeMs: z.number(), tokens: z.number().nullable(), cost: z.number().nullable(),
  coverage: z.object({ agents: coverage, activeAgents: coverage, activeMs: coverage, tokens: coverage, cost: coverage }),
});
export type LeadStats = z.infer<typeof statsSchema>;
const records = z.object({
  pools: z.array(z.object({
    poolId: z.string(), revision: z.number(), goal: z.string(), state: z.string(), total: z.number(), done: z.number(), running: z.number(), blocked: z.number(),
    title: z.string().optional(), summary: z.string().optional(), accepted: z.number().optional(), outcome: squadOutcomeSchema.optional(), closedAt: z.number().optional(),
    followUps: z.array(z.object({
      key: z.string(), title: z.string().optional(),
      followUp: z.object({ squadId: z.string(), key: z.string(), attempt: z.number(), findingId: z.string() }),
    })).optional(),
  })),
  evidence: z.array(z.object({
    id: z.string(), source: z.enum(['session', 'quota', 'pool']), at: z.number(), text: z.string(), state: z.string(),
    title: z.string().optional(), sessionId: z.string().optional(), machine: z.string().optional(), machineId: z.string().optional(), poolId: z.string().optional(),
  })),
  decisions: z.array(z.object({
    id: z.string(), at: z.number(), topic: z.string(), decision: z.string(), reason: z.string().nullable(),
    authority: z.enum(['user', 'lead']), note: z.string().optional(), messageId: z.string().optional(),
    supersedes: z.string().optional(), supersededBy: z.string().optional(),
  })),
});
const agentLink = z.object({ sessionId: z.string(), title: z.string().nullable(), machineId: z.string().nullish() });
const directionSchema = records.extend({
  id: z.string(), title: z.string(), goal: z.string().nullable(), line: z.string(),
  state: z.enum(['active', 'closed']), closedAt: z.number().nullable(), updatedAt: z.number(),
  results: z.array(z.string()), stats: statsSchema,
  sessions: z.array(agentLink.extend({
    machine: z.string().nullable(),
    active: z.boolean().optional(),
    wait: z.object({ since: z.number(), children: z.array(z.string()) }).optional(),
    remoteWait: z.enum(['shell', 'image', 'subagent']).optional(),
  })),
});
export type LeadDirection = z.infer<typeof directionSchema>;
const compactDirection = directionSchema.omit({ evidence: true, decisions: true, pools: true, sessions: true }).extend({
  sessions: z.array(agentLink),
  poolIds: z.array(z.string()).optional(),
});
export type DirectionPreview = z.infer<typeof compactDirection>;
const historySchema = records.pick({ decisions: true }).extend({ nextBefore: z.number().nullable() });
const overviewSchema = records.extend({
  sessionId: z.string(), stale: z.boolean(), summary: z.string(), summaryAt: z.number().nullable(), summaryOutdated: z.boolean().optional(),
  refresh: z.object({ running: z.boolean(), needed: z.boolean(), nextAllowedAt: z.number().nullable(), error }),
  strategy: z.object({ enabled: z.boolean(), running: z.boolean(), error, lastReviewAt: z.number().nullable() }),
  nextBefore: z.number().nullable(), stats: statsSchema.optional(), directions: z.array(compactDirection).optional(),
});
type Overview = z.infer<typeof overviewSchema>;

async function read<T>(schema: z.ZodType<T>, sessionId: string, directory: string, action: 'lead.overview' | 'lead.refreshOverview' | 'lead.strategy', signal: AbortSignal, input?: { before: number } | { directionId: string } | { locale: Locale; enabled?: boolean }) {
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

async function loadDirection(sessionId: string, directory: string, id: string, signal: AbortSignal) {
  const { direction } = await read(z.object({ direction: directionSchema.nullable() }), sessionId, directory, 'lead.overview', signal, { directionId: id });
  if (direction?.id !== id) throw new Error('Missing direction');
  return direction;
}

export function useDirection(sessionId: string, directory: string, id: string | undefined, snapshot: Overview | undefined) {
  const load = React.useCallback((leadId: string, directionId: string, signal: AbortSignal) =>
    loadDirection(leadId, directory, directionId, signal), [directory]);
  return useSelectedDirection(sessionId, id, snapshot?.directions, load);
}

export function useOverview({ sessionId, directory, digestAt, sent, agents }: Props) {
  const { locale } = useI18n();
  const available = !isVSCodeRuntime();
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [data, setData] = React.useState<Overview>();
  const [busy, setBusy] = React.useState<'read' | 'refresh' | 'strategy' | 'older' | null>(available ? 'read' : null);
  const [failed, setFailed] = React.useState(false);
  const [deadline, setDeadline] = React.useState<number | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const explicit = React.useRef<Promise<void> | null>(null);
  const generation = React.useRef(0);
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
      if (agents || document.hidden || !(running || (!page.stale && needed && waitUntil === null))) return;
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
  }, [sessionId, directory, agents, locale]);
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
  const reload = useLeadOverviewSync({ sessionId, directory, digestAt, sent, deadline: agents || busy ? null : deadline, active: available && (!agents || settingsOpen) }, run, abort, stopRefresh);
  return { data, busy, failed, reload: () => {
    if (!data) {
      setFailed(false);
      setBusy('read');
    }
    reload();
  }, run, settingsOpen, setSettingsOpen };
}

export type OverviewState = ReturnType<typeof useOverview>;
