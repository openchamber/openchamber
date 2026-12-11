import type { UsageLimitRow } from '@/components/usage/usageGroups';
import type { UsageLimitReset } from '@/types';

const targetRow = (rows: readonly UsageLimitRow[], reset: UsageLimitReset) => {
  if (reset.kind === 'session') return rows.find((row) => row.key === 'window-5h');
  if (reset.kind === 'weekly') return rows.find((row) => row.key === 'window-7d' || row.key === 'window-weekly');
  if (reset.kind === 'model') return rows.find((row) => row.subtitle !== undefined && row.subtitle === reset.model);
  return undefined;
};

export function placeLimitResets(rows: readonly UsageLimitRow[], resets: readonly UsageLimitReset[]) {
  const byRow = new Map<string, UsageLimitReset[]>();
  const fallback = rows.find((row) => row.window.usedPercent !== null) ?? rows[0];
  const unplaced: UsageLimitReset[] = [];
  for (const reset of resets) {
    const row = targetRow(rows, reset) ?? fallback;
    if (!row) {
      unplaced.push(reset);
      continue;
    }
    byRow.set(row.key, [...(byRow.get(row.key) ?? []), reset]);
  }
  return { byRow, unplaced };
}
