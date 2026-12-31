import type { BigIntStats } from 'node:fs';
import { binding } from '../../native.js';
import { readPlanHandle, withPlanFile } from './plan-file.js';
import type * as Plans from '../../../contracts/lib/project-context/plan-progress.js';

export const parsePlanProgress = binding<typeof Plans.parsePlanProgress>('spaces.plansProgress');
type Summary = NonNullable<Awaited<ReturnType<ReturnType<typeof Plans.createPlanSummaryCache>['summaryOf']>>>;
type Entry = Pick<BigIntStats, 'mtimeNs' | 'size' | 'dev' | 'ino'> & { summary: Summary };
const cached = binding<(entries: Map<string, Entry>, file: string, stat: BigIntStats) => Summary | null>('spaces.plansCached');

export const createPlanSummaryCache: typeof Plans.createPlanSummaryCache = ({ fsPromises, parseTitle }) => {
  const entries = new Map<string, Entry>();
  async function summaryOf(file: string) {
    const result = await withPlanFile(fsPromises, file, 'read', async (handle, stat) => {
      const previous = cached(entries, file, stat);
      if (previous) return previous;
      const { mtimeNs, size, dev, ino } = stat;
      const { text, complete } = await readPlanHandle(handle);
      const summary = {
        title: parseTitle(text), progress: complete ? parsePlanProgress(text) : null, mtimeMs: Number(mtimeNs / 1_000_000n),
      };
      entries.set(file, { mtimeNs, size, dev, ino, summary });
      return summary;
    });
    if (!result) entries.delete(file);
    return result;
  }
  return { summaryOf };
};
