import { readPlanHandle, withPlanFile, type PlanFiles } from './plan-file.js';

export interface PlanProgress {
  done: number;
  total: number;
}

interface PlanSummary {
  title: string;
  progress: PlanProgress | null;
  mtimeMs: number;
}

interface PlanSummaryCacheDependencies {
  fsPromises: PlanFiles;
  parseTitle: (raw: string) => string;
}

const STEPS_HEADING = /^##\s+steps\s*$/i;
const SECTION_END = /^#{1,2}\s/;
const CHECKLIST_ITEM = /^\s*[-*+]\s+\[([ xX])\]\s/;

export const parsePlanProgress = (raw: string): PlanProgress | null => {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => STEPS_HEADING.test(line));
  if (start === -1) return null;
  let done = 0;
  let total = 0;
  for (const line of lines.slice(start + 1)) {
    if (SECTION_END.test(line)) break;
    const item = line.match(CHECKLIST_ITEM);
    if (!item) continue;
    total += 1;
    if (item[1] !== ' ') done += 1;
  }
  return total === 0 ? null : { done, total };
};

export const createPlanSummaryCache = ({ fsPromises, parseTitle }: PlanSummaryCacheDependencies) => {
  const entries = new Map<string, { mtimeNs: bigint; size: bigint; dev: bigint; ino: bigint; summary: PlanSummary }>();

  const summaryOf = async (filePath: string) => {
    const summary = await withPlanFile(fsPromises, filePath, 'read', async (handle, { mtimeNs, size, dev, ino }) => {
      const cached = entries.get(filePath);
      if (cached && cached.mtimeNs === mtimeNs && cached.size === size && cached.dev === dev && cached.ino === ino) {
        return cached.summary;
      }
      const { text, complete } = await readPlanHandle(handle);
      const read = { title: parseTitle(text), progress: complete ? parsePlanProgress(text) : null, mtimeMs: Number(mtimeNs / 1_000_000n) };
      entries.set(filePath, { mtimeNs, size, dev, ino, summary: read });
      return read;
    });
    if (!summary) entries.delete(filePath);
    return summary;
  };

  return { summaryOf };
};
