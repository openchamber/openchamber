import type { GitLogEntry } from '@/lib/api/types';

const hues = [245, 300, 170, 65, 350, 125, 205, 25, 270, 95];
export const trackColor = (track: number) => `oklch(from var(--chart-1) l c ${hues[track % hues.length]})`;

type Lane = { column: number; track: number };
type Segment = { track: number; from: number; to: number; half: 'top' | 'bottom' | 'full' };
export type GraphRow = Lane & { segments: Segment[]; merge: boolean };

export function layoutCommitGraph(commits: readonly Pick<GitLogEntry, 'hash' | 'parents'>[]) {
  const active = new Map<number, Lane & { target: string }>();
  let nextTrack = 0;
  let columns = 0;
  function open(): Lane {
    let column = 0;
    while (active.has(column)) column++;
    columns = Math.max(columns, column + 1);
    return { column, track: nextTrack++ };
  }

  const rows = commits.map(({ hash, parents }): GraphRow => {
    const incoming = Array.from(active.values()).filter(lane => lane.target === hash);
    const node = incoming.reduce<Lane | undefined>((first, lane) =>
      !first || lane.column < first.column ? lane : first, undefined) ?? open();
    const segments: Segment[] = [];
    for (const lane of active.values()) {
      const { column: from, track } = lane;
      if (lane.target === hash) {
        segments.push({ track, from, to: node.column, half: 'top' });
        active.delete(from);
      } else {
        segments.push({ track, from, to: from, half: 'full' });
      }
    }
    parents.forEach((target, index) => {
      const existing = index > 0 && Array.from(active.values()).find(lane => lane.target === target);
      const lane = existing || (index === 0 ? node : open());
      segments.push({ track: lane.track, from: node.column, to: lane.column, half: 'bottom' });
      if (!existing) active.set(lane.column, { ...lane, target });
    });
    return { column: node.column, track: node.track, segments, merge: parents.length > 1 };
  });
  const spacing = Math.min(15, 90 / Math.max(1, columns - 1));
  return { rows, spacing, width: 20 + (columns - 1) * spacing };
}
