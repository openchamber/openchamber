import React from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';

const snapshot = z.object({
  capacity: z.number().int().positive(),
  runs: z.array(z.object({
    id: z.number(), label: z.string(), session: z.string(), pid: z.number(),
    state: z.enum(['reserved', 'waiting', 'running']),
  })),
});

export type HeavyRun = z.infer<typeof snapshot>['runs'][number];

export function useHeavyRunQueue(directory: string | undefined, refresh: number) {
  const [data, setData] = React.useState<z.infer<typeof snapshot> | 'unavailable' | null>(null);
  React.useEffect(() => {
    const abort = new AbortController();
    let cancelNext: (() => void) | undefined;
    async function read() {
      try {
        const res = await runtimeFetch('/api/heavy-runs', { directory, signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        const result = snapshot.parse(await res.json());
        if (abort.signal.aborted) return;
        setData(result);
        cancelNext = afterDelay(3000, () => void read());
      } catch {
        if (!abort.signal.aborted) setData('unavailable');
      }
    }
    void read();
    return () => { abort.abort(); cancelNext?.(); };
  }, [directory, refresh]);
  return data;
}
