export const sessionActivityDurationLocale = "uk";
export const sessionActivityDurationClass = "text-[12px] leading-[17px]";

type Timing = {
  running?: boolean;
  elapsedMs?: number;
  measuredMs?: number;
  recordedMs?: number;
  width?: number;
  direction?: "ltr" | "rtl";
};

function state(name: string, english: string | null, {
  running = false,
  elapsedMs,
  measuredMs,
  recordedMs,
  width = 320,
  direction = "ltr",
}: Timing) {
  const id = `session-activity-duration-${name}`;
  return { id, english, width, direction, elapsedMs, measuredMs, recordedMs, props: { sessionId: id, running } };
}

export const sessionActivityDurationStates = [
  state("running", "7s", { running: true, elapsedMs: 7_400, measuredMs: 83_000 }),
  state("running-no-start", null, { running: true, measuredMs: 83_000 }),
  state("running-future-start", "0s", { running: true, elapsedMs: -5_000 }),
  state("settled-no-duration", null, { elapsedMs: 7_400 }),
  state("settled-zero", "0s", { measuredMs: 0 }),
  state("settled-subsecond", "0s", { measuredMs: 999 }),
  state("settled-seconds", "7s", { measuredMs: 7_400 }),
  state("settled-last-second", "59s", { measuredMs: 59_999 }),
  state("settled-minute", "1m 0s", { measuredMs: 60_000 }),
  state("settled-recorded", "1m 23s", { measuredMs: 7_400, recordedMs: 83_000 }),
  state("settled-last-minute", "59m 59s", { measuredMs: 3_599_000 }),
  state("settled-hour", "1h 0m", { measuredMs: 3_600_000 }),
  state("settled-drop-seconds", "1h 2m", { measuredMs: 3_753_000 }),
  state("settled-many-hours", "25h 0m", { measuredMs: 90_000_000 }),
  state("settled-negative", "0s", { measuredMs: -5_000 }),
  state("narrow", "12345h 59m", { measuredMs: 44_445_540_000, width: 100 }),
  state("rtl", "1h 2m", { measuredMs: 3_753_000, direction: "rtl" }),
] as const;
