import React from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useLatestRef } from './useLatestRef';
import { useLeadOverviewSync } from './useLeadOverview';
import { createLeadReader, usePublishLeadRead } from './useLeadReader';

const rowSchema = z.object({
  id: z.string(), kind: z.enum(['task', 'session', 'run']), title: z.string(), state: z.string(), since: z.number().nullable(),
  cause: z.object({ code: z.string(), name: z.string().optional(), count: z.number().optional(), of: z.number().optional(), at: z.number().optional() }).nullable(),
  nodeId: z.string().nullable(), sessionId: z.string().nullable(),
  task: z.object({ poolId: z.string(), key: z.string() }).nullable(),
});
export type BoardRow = z.infer<typeof rowSchema>;

const sectionSchema = z.object({ total: z.number(), more: z.boolean(), items: z.array(rowSchema) });
const boardSchema = z.object({
  sessionId: z.string(), at: z.number(), complete: z.boolean(), unread: z.array(z.string()), asking: z.number(),
  spend: z.object({ tokens: z.number().nullable(), cost: z.number().nullable(), missing: z.number(), own: z.number().nullable() }),
  asks: z.array(z.object({ sessionId: z.string(), title: z.string(), nodeId: z.string().nullable() })),
  stuckTasks: z.record(z.string(), z.number()),
  squadTokens: z.record(z.string(), z.number()).optional(),
  waitingTasks: z.array(z.object({ sessionId: z.string(), poolId: z.string(), running: z.boolean() })).optional(),
  sections: z.object({ stuck: sectionSchema, agents: sectionSchema, finished: sectionSchema, runs: sectionSchema.optional() }),
});
export type LeadBoard = z.infer<typeof boardSchema>;
export type BoardSection = keyof LeadBoard['sections'];

const LEAST_GAP_MS = 3000;
const MOST_GAP_MS = 30_000;
const READ_SHARE = 20;
const MORE_ROWS = 25;
const MOST_ROWS = 5000;
const ANSWER_SETTLES_MS = 90_000;

type Input = { lists: Partial<Record<BoardSection, number>> & { waiting: readonly string[] } };

async function readBoard(sessionId: string, directory: string, input: Input, signal?: AbortSignal) {
  const response = await runtimeFetch('/api/openchamber/control', {
    method: 'POST', signal, directory, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'lead.boardView', input: { sessionId, ...input } }),
  });
  if (!response.ok) throw new Error(`Board: ${response.status}`);
  return boardSchema.parse(await response.json());
}

type BoardProps = {
  sessionId: string; directory: string; digestAt?: number; sent: number; waiting: readonly string[]; active: boolean;
  asking: readonly string[];
};

const useBoardReader = createLeadReader<LeadBoardState>();

export function useLeadBoard(props: BoardProps) {
  const { reading, shared, publish } = useBoardReader(props.sessionId, props.directory, props.active);
  const local = useBoardState({ ...props, active: reading });
  usePublishLeadRead(reading, publish, local);
  return shared ?? local;
}

function useBoardState({ sessionId, directory, digestAt, sent, waiting, asking, active }: BoardProps) {
  const [data, setData] = React.useState<LeadBoard>();
  const [unseen, setUnseen] = React.useState<LeadBoard['asks']>([]);
  const waitingNow = useLatestRef(waiting);
  const askingNow = useLatestRef(asking);
  const answered = React.useRef(new Map<string, number>());
  const [failed, setFailed] = React.useState(false);
  const [lists, setLists] = React.useState<Partial<Record<BoardSection, number>>>({});
  const wanted = React.useRef(lists);
  const request = React.useRef<AbortController | null>(null);
  const nextAt = React.useRef(0);
  const urgent = React.useRef(false);
  const endPause = React.useRef<(() => void) | null>(null);

  const run = React.useCallback(async () => {
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const left = nextAt.current - Date.now();
    if (left > 0 && !urgent.current) {
      await new Promise<void>((resolve) => {
        const cancel = afterDelay(left, resolve);
        endPause.current = () => { cancel(); resolve(); };
      });
      endPause.current = null;
    }
    if (signal.aborted) return;
    urgent.current = false;
    const startedAt = Date.now();
    try {
      const next = await readBoard(sessionId, directory, { lists: { ...wanted.current, runs: wanted.current.runs ?? 10, waiting: askingNow.current } }, signal);
      if (signal.aborted) return;
      if (next.sessionId !== sessionId) throw new Error('Unexpected lead');
      setData(next);
      const settling = Date.now() - ANSWER_SETTLES_MS;
      setUnseen(next.asks.filter((ask) => !waitingNow.current.includes(ask.sessionId) && (answered.current.get(ask.sessionId) ?? 0) < settling));
      setFailed(false);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      const now = Date.now();
      nextAt.current = now + Math.min(MOST_GAP_MS, Math.max(LEAST_GAP_MS, READ_SHARE * (now - startedAt)));
    }
  }, [sessionId, directory, waitingNow, askingNow]);
  const abort = React.useCallback(() => {
    request.current?.abort();
    endPause.current?.();
  }, []);
  const reload = useLeadOverviewSync({ sessionId, directory, digestAt, sent, deadline: null, active }, run, abort);
  const readNow = React.useCallback(() => {
    urgent.current = true;
    if (endPause.current) endPause.current();
    else reload();
  }, [reload]);
  const waitingKey = [...waiting, ...asking].sort().join();
  const readKey = React.useRef(waitingKey);
  React.useEffect(() => {
    if (readKey.current === waitingKey) return;
    for (const id of readKey.current.split(',')) answered.current.set(id, Date.now());
    readKey.current = waitingKey;
    readNow();
  }, [waitingKey, readNow]);
  const show = React.useCallback((section: BoardSection, rows: number | undefined) => {
    wanted.current = { ...wanted.current, [section]: rows };
    setLists(wanted.current);
  }, []);
  return React.useMemo(() => ({
    data, failed, reload: readNow, missed: unseen.filter((ask) => !waiting.includes(ask.sessionId)),
    expanded: (section: BoardSection) => lists[section] !== undefined,
    more: (section: BoardSection) => {
      const shown = wanted.current[section] ?? 0;
      show(section, Math.min(MOST_ROWS, shown ? shown * 2 : MORE_ROWS));
      readNow();
    },
    less: (section: BoardSection) => {
      show(section, undefined);
      readNow();
    },
  }), [data, failed, readNow, unseen, lists, show, waiting]);
}
export type LeadBoardState = ReturnType<typeof useBoardState>;
