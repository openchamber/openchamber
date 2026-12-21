export type Daypart = 'morning' | 'day' | 'evening' | 'night';

const DAYPART_STARTS: readonly [number, Daypart][] = [[5, 'morning'], [12, 'day'], [17, 'evening'], [22, 'night']];

export const daypartAt = (hour: number): Daypart => {
  let current: Daypart = 'night';
  for (const [start, daypart] of DAYPART_STARTS) if (hour >= start) current = daypart;
  return current;
};

export const msUntilNextDaypart = (now: Date): number => {
  const next = new Date(now);
  const start = DAYPART_STARTS.find(([hour]) => hour > now.getHours())?.[0];
  if (start === undefined) {
    next.setDate(next.getDate() + 1);
    next.setHours(DAYPART_STARTS[0][0], 0, 0, 0);
  } else {
    next.setHours(start, 0, 0, 0);
  }
  return next.getTime() - now.getTime();
};
