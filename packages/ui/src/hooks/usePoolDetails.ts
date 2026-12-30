import React from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useLeadVisible } from './useLeadOverview';

const text = z.string();
const base = z.object({ sessionId: text, poolId: text, revision: z.number() });
export const squadOutcomeSchema = z.enum(['pass', 'fail', 'blocked', 'ready', 'partial']);
const spent = z.object({ cost: z.number(), tokens: z.number(), missing: z.boolean() });
const interval = z.object({
  attempt: z.number(), model: text, startedAt: z.number().optional(), finishedAt: z.number().optional(),
  sessionId: text.optional(), machine: text.optional(), machineId: text.optional(), phase: text.optional(),
  worker: text.optional(), spent: spent.optional(), reason: text.optional(), outcome: squadOutcomeSchema.optional(),
});
const reportFields = {
  summary: text.optional(), evidence: z.array(text).optional(), outcome: squadOutcomeSchema.optional(),
  findings: z.array(z.object({ id: text, title: text, detail: text })).optional(),
  artifacts: z.array(z.object({
    id: text, name: text, mime: text, size: z.number(), label: text, pair: text.optional(),
    kind: z.enum(['screenshot', 'before', 'after', 'test', 'file', 'measurement']),
  })).optional(),
};
const result = z.object(reportFields);
const updates = z.array(result.extend({ waitingFor: text.optional() })).optional();
const taskFields = {
  escalated: z.boolean().optional(),
  dependencyConditions: z.record(text, z.enum(['result', 'pass', 'accepted'])).optional(),
  key: text, title: text.optional(), worker: text.optional(), accepted: z.boolean().optional(),
  outcome: squadOutcomeSchema.optional(), summary: text.optional(), verifies: text.optional(),
  followUp: z.object({ squadId: text, key: text, attempt: z.number(), findingId: text }).optional(),
  intervals: z.array(interval).optional(), spent: spent.optional(), reason: text.optional(),
  reworks: z.number().optional(), phaseIndex: z.number().optional(),
};
const queue = base.extend({
  result: z.object({
    conclusion: z.enum(['met', 'partly', 'not met']), summary: text, evidence: z.array(text),
    remaining: text.optional(), decision: text.optional(),
  }).optional(),
  messageCount: z.number().int().nonnegative().optional(),
  messageRevision: z.number().optional(),
  tasks: z.array(z.object({
    ...taskFields,
    role: text, brief: text.optional(), state: z.enum(['running', 'blocked', 'queued', 'done', 'cancelled']),
    dependsOn: z.array(text).default([]), dependencies: z.array(text).optional(),
    startedAt: z.number().optional(), finishedAt: z.number().optional(), attempts: z.number().optional(),
    question: text.optional(), waiting: z.array(text), model: text.optional(),
    reasons: z.array(z.object({ code: text, name: text.optional(), count: z.number().optional(), of: z.number().optional() })).optional(),
    machine: text.optional(), machineId: text.optional(), sessionId: text.optional(),
  })),
});
export const taskSchema = base.extend({
  ...taskFields, ...reportFields,
  brief: text, acceptance: text.optional(), dependsOn: z.array(text), resources: z.array(text),
  updates,
  question: text.optional(), answer: text.optional(),
  history: z.array(interval.extend({ report: result.optional(), artifacts: reportFields.artifacts, updates })).optional(),
  phases: z.array(z.object({ name: text, brief: text, resources: z.array(text) })).optional(),
  decisions: z.array(z.object({ at: z.number(), by: text, reason: text, attempt: z.number(), action: text })).optional(),
});
export const messagesSchema = base.extend({
  messages: z.array(z.object({
    id: z.number(), at: z.number(), from: text, text, recipients: z.array(text),
    peer: z.object({ title: text, incoming: z.boolean() }).optional(),
    to: z.object({ agent: text.optional(), task: text.optional(), tasks: z.array(text).optional(), role: text.optional(), group: text.optional() }),
  })),
});

export type PoolRequest = z.infer<typeof base>;
export const queueSchema = queue.extend({ details: taskSchema.optional() });
export type SquadRow = z.infer<typeof queueSchema>['tasks'][number];
export type SquadDetail = z.infer<typeof taskSchema>;

const artifactSchema = z.object({
  id: text, name: text, base64: z.base64().min(1),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/octet-stream']),
});

export function useSquadArtifact({ sessionId, poolId, key }: SquadDetail, directory: string,
  { id, mime, name }: NonNullable<SquadDetail['artifacts']>[number]) {
  const [preview, show] = React.useState<{ image?: string; text?: string; download: string }>();
  const [failed, fail] = React.useState(false);
  const [retry, reload] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const response = await runtimeFetch('/api/openchamber/control', {
        method: 'POST', directory, signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'lead.poolDetails', input: { sessionId, poolId, key, artifactId: id } }),
      });
      if (!response.ok) throw new Error(`Squad artifact: ${response.status}`);
      const file = artifactSchema.parse(await response.json());
      if (signal.aborted) return;
      if (file.id !== id || file.mime !== mime || file.name !== name) throw new Error('Unexpected squad artifact');
      const image = mime.startsWith('image/') ? `data:${mime};base64,${file.base64}` : undefined;
      const content = mime === 'text/plain'
        ? new TextDecoder().decode(Uint8Array.from(atob(file.base64), char => char.charCodeAt(0))) : undefined;
      show({ image, text: content, download: `data:application/octet-stream;base64,${file.base64}` });
    };
    void load().catch(() => { if (!signal.aborted) fail(true); });
    return () => controller.abort();
  }, [directory, sessionId, poolId, key, id, mime, name, retry]);
  return { preview, failed, onError: () => fail(true), retry: () => { fail(false); show(undefined); reload(); } };
}

export function usePoolDetails<T extends PoolRequest & { key?: string; messages?: unknown[] }>(
  { sessionId, poolId, revision, messageCount, messageRevision = 0 }: PoolRequest & { messageCount?: number; messageRevision?: number }, directory: string, schema: z.ZodType<T>, key?: string,
  selectedKey?: string, supplied?: T, peers?: string,
) {
  const visible = useLeadVisible();
  const messages = Object.is(schema, messagesSchema);
  const selected = React.useRef(selectedKey);
  const loadedPeers = React.useRef<string | undefined>(undefined);
  React.useLayoutEffect(() => { selected.current = selectedKey; }, [selectedKey]);
  const [data, setData] = React.useState<T>();
  const [failed, setFailed] = React.useState(false);
  const [retry, reload] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!visible || supplied || !poolId) return;
    if (data && data.sessionId === sessionId && data.poolId === poolId && data.key === key && loadedPeers.current === peers) {
      if (data.revision >= revision || (messages && data.revision >= messageRevision && messageCount !== undefined && data.messages?.length === messageCount)) return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      const response = await runtimeFetch('/api/openchamber/control', {
        method: 'POST', signal, directory, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'lead.poolDetails', input: { sessionId, poolId, key, selectedKey: selected.current, messages: messages || undefined } }),
      });
      if (!response.ok) throw new Error(`Squad: ${response.status}`);
      const result = schema.parse(await response.json());
      if (result.sessionId !== sessionId || result.poolId !== poolId || result.key !== key || result.revision < revision) {
        throw new Error('Unexpected squad response');
      }
      if (!signal.aborted) {
        loadedPeers.current = peers;
        setData(result);
      }
    };
    setFailed(false);
    void read().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [sessionId, directory, poolId, revision, schema, key, retry, visible, supplied, data, messages, messageCount, messageRevision, peers]);
  const own = data?.poolId === poolId && data.sessionId === sessionId && data.key === key ? data : undefined;
  return { data: supplied ?? own, failed: !supplied && failed, reload };
}

export function useSquadQueue({ sessionId, directory, poolId = '', revision = 0, selectedKey, peers }: {
  peers?: string | undefined;
  sessionId: string; directory: string; poolId?: string; revision?: number; selectedKey?: string;
}) {
  return usePoolDetails({ sessionId, poolId, revision }, directory, queueSchema, undefined, selectedKey, undefined, peers);
}
export type SquadQueue = ReturnType<typeof useSquadQueue>;
