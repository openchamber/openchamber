import type { SquadRow } from '@/hooks/usePoolDetails';

type Timing = {
  attempt?: number;
  start?: number;
  end?: number;
  live?: boolean;
};

const timestamp = (value?: number) => value !== undefined && Number.isFinite(new Date(value).getTime()) ? value : undefined;

function taskTimes(task: SquadRow): Timing[] {
  const start = timestamp(task.startedAt);
  const finish = timestamp(task.finishedAt);
  const end = start !== undefined && finish !== undefined && finish < start ? undefined : finish;
  const running = task.state === 'running';
  const intervals = task.intervals ?? [];
  if (!intervals.length) {
    if ((task.attempts ?? 0) > 1 || task.reworks) {
      return [start === undefined ? null : { start }, end === undefined ? null : { end }].filter(item => item !== null);
    }
    return [{ start, end, live: running && start !== undefined && finish === undefined }];
  }
  const times: Timing[] = intervals.map((item, index) => {
    const first = item.attempt === 1;
    const last = index === intervals.length - 1 && item.attempt === task.attempts;
    const from = timestamp(item.startedAt) ?? (first ? start : undefined);
    const to = timestamp(item.finishedAt) ?? (last && !running ? end : undefined);
    return {
      attempt: item.attempt, start: from,
      end: from !== undefined && to !== undefined && to < from ? undefined : to,
      live: running && index === intervals.length - 1 && (!task.attempts || last) && from !== undefined && to === undefined,
    };
  });
  if (start !== undefined && intervals[0].attempt > 1 && start < (times[0].start ?? Infinity)) times.unshift({ start });
  if (end !== undefined && (task.attempts ?? 0) > intervals[intervals.length - 1].attempt) times.push({ end });
  return times;
}

export function squadTiming(tasks: SquadRow[]) {
  let start = Infinity;
  let end = -Infinity;
  let live = false;
  const rows = tasks.map(task => {
    const times = taskTimes(task);
    for (const time of times) {
      start = Math.min(start, time.start ?? time.end ?? Infinity);
      end = Math.max(end, time.end ?? time.start ?? -Infinity);
      live ||= !!time.live;
    }
    return { task, times };
  });
  return { start, end, live, rows };
}
