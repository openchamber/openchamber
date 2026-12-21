import React from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useLeadVisible } from './useLeadOverview';

const text = z.string();
const base = z.object({ sessionId: text, poolId: text, revision: z.number() });
const queue = base.extend({
  tasks: z.array(z.object({
    key: text, role: text, brief: text, state: z.enum(['running', 'blocked', 'queued', 'done', 'cancelled']),
    question: text.optional(), waiting: z.array(text), model: text.optional(),
    machine: text.optional(), machineId: text.optional(), sessionId: text.optional(),
  })),
});
export const taskSchema = base.extend({
  key: text, brief: text, acceptance: text.optional(), dependsOn: z.array(text), resources: z.array(text),
  question: text.optional(), answer: text.optional(), summary: text.optional(), evidence: z.array(text).optional(),
});

export type PoolRequest = z.infer<typeof base>;
export const queueSchema = queue.extend({ details: taskSchema.optional() });

export function usePoolDetails<T extends PoolRequest & { key?: string }>(
  { sessionId, poolId, revision }: PoolRequest, directory: string, schema: z.ZodType<T>, key?: string,
  selectedKey?: string, supplied?: T,
) {
  const visible = useLeadVisible();
  const selected = React.useRef(selectedKey);
  React.useLayoutEffect(() => { selected.current = selectedKey; }, [selectedKey]);
  const [data, setData] = React.useState<T>();
  const [failed, setFailed] = React.useState(false);
  const [retry, reload] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!visible || supplied || (data && data.sessionId === sessionId && data.poolId === poolId && data.key === key && data.revision >= revision)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      const response = await runtimeFetch('/api/openchamber/control', {
        method: 'POST', signal, directory, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'lead.poolDetails', input: { sessionId, poolId, key, selectedKey: selected.current } }),
      });
      if (!response.ok) throw new Error(`Squad: ${response.status}`);
      const result = schema.parse(await response.json());
      if (result.sessionId !== sessionId || result.poolId !== poolId || result.key !== key || result.revision < revision) {
        throw new Error('Unexpected squad response');
      }
      if (!signal.aborted) setData(result);
    };
    setFailed(false);
    void read().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [sessionId, directory, poolId, revision, schema, key, retry, visible, supplied, data]);
  return { data: supplied ?? data, failed: !supplied && failed, reload };
}
