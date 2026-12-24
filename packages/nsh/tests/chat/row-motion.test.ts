import { describe, expect, test } from "nsh/test";
import { createFrameLoop } from "@/lib/motion/springLoop";

import { summarizeActivity } from "../../src/chat/activity-summary";
import { createRowMotions } from "../../src/chat/row-motion";
import type { Row } from "../../src/chat/rows";
import { GROW_DURATION_S, HeightMotion, type MotionPlace } from "../../src/ui/motion/height-motion";

function frames() {
  let pending: ((time: number) => void) | null = null;
  let time = 0;
  const loop = createFrameLoop((run) => {
    pending = run;
    return () => { pending = null; };
  });
  const frame = async (count = 1) => {
    for (let at = 0; at < count; at += 1) {
      await Promise.resolve();
      time += 1000 / 60;
      const run = pending;
      pending = null;
      run?.(time);
    }
  };
  return { loop, frame, moving: () => pending !== null };
}

const IN_VIEW: MotionPlace = { top: 100, viewportTop: 0, viewportBottom: 800 };

const box = (options: { open: boolean; from: number; natural: () => number; fold?: boolean; place?: MotionPlace | null }) => {
  const clock = frames();
  const rests: boolean[] = [];
  const motion = new HeightMotion({
    ...options, fold: options.fold ?? false, durationS: GROW_DURATION_S, loop: clock.loop,
    place: () => (options.place === undefined ? IN_VIEW : options.place), onRest: (open) => rests.push(open),
  });
  return { ...clock, motion, rests };
};

describe("height motion", () => {
  test("opens from nothing to the content's height without overshoot and lets go of it at rest", async () => {
    const { motion, frame, rests } = box({ open: true, from: 0, natural: () => 120 });
    expect(motion.frame()).toEqual({ height: 0, feather: 24 });
    const heights: number[] = [];
    for (let at = 0; at < 60 && motion.frame(); at += 1) {
      await frame();
      const shown = motion.frame();
      if (shown) heights.push(shown.height);
    }
    expect(heights.length).toBeGreaterThan(10);
    expect(heights.every((height, at) => at === 0 || height >= heights[at - 1])).toBe(true);
    expect(Math.max(...heights)).toBeLessThanOrEqual(120);
    expect(motion.frame()).toBeNull();
    expect(rests).toEqual([true]);
  });

  test("waits for the content's first layout, then chases a height that keeps growing", async () => {
    let natural = 0;
    const { motion, frame, rests } = box({ open: true, from: 0, natural: () => natural });
    await frame(5);
    expect(motion.height).toBe(0);
    for (let at = 0; at < 120; at += 1) {
      natural += 4;
      await frame();
    }
    expect(rests).toEqual([]);
    expect(motion.height).toBeGreaterThan(400);
    await frame(60);
    expect(rests).toEqual([true]);
  });

  test("turns round where it is", async () => {
    const { motion, frame, rests } = box({ open: true, from: 0, natural: () => 120 });
    await frame(6);
    const reached = motion.height;
    motion.hide();
    await frame();
    expect(Math.abs(motion.height - reached)).toBeLessThan(20);
    await frame(60);
    expect(rests).toEqual([false]);
    expect(motion.frame()).toEqual({ height: 0, feather: 0 });
  });

  test("a fold taller than the view moves only what shows of it", async () => {
    const { motion, frame } = box({ open: false, from: 5000, natural: () => 0, fold: true });
    await frame();
    expect(motion.height).toBeLessThanOrEqual(700);
  });
});

const group = (over: Partial<Extract<Row, { kind: "group" }>> = {}): Row => ({
  kind: "group", key: "g:1", turnId: "t", depth: 0, open: true, live: false,
  summary: summarizeActivity([], () => null), ...over,
});
const step = (key: string, depth = 1): Row => ({ kind: "reasoning", key, turnId: "t", depth, partId: key, open: false, inline: false, live: false, preview: "" });
const text = (key: string): Row => ({ kind: "text", key, turnId: "t", depth: 0, partId: key, live: false });

const list = () => {
  const clock = frames();
  const motions = createRowMotions({ place: async () => IN_VIEW, viewportHeight: () => 800, loop: clock.loop });
  for (const key of ["g:1", "a", "b", "c", "end"]) motions.measured(key, 30);
  return { ...clock, motions };
};

describe("row motion", () => {
  test("an opened group's rows share one box and the rows below are not clipped", async () => {
    const { motions, frame } = list();
    const closed = [group({ open: false }), text("end")];
    const open = [group(), step("a"), step("b"), text("end")];
    motions.intendFold("g:1");
    motions.plan(closed, open, true);
    expect(motions.styleOf("a")?.height).toBe(0);
    expect(motions.styleOf("b")?.height).toBe(0);
    expect(motions.styleOf("end")).toBeUndefined();
    await frame(3);
    expect(motions.styleOf("a")?.height ?? 30).toBeGreaterThan(0);
    await frame(60);
    expect(motions.styleOf("a")).toBeUndefined();
    expect(motions.styleOf("b")).toBeUndefined();
  });

  test("a closed group's rows are drawn after its line until they are gone", async () => {
    const { motions, frame } = list();
    const open = [group(), step("a"), step("b"), text("end")];
    motions.intendFold("g:1");
    motions.plan(open, [group({ open: false }), text("end")], true);
    const [closing] = motions.closingAfter("g:1");
    expect(closing.rows.map((row) => row.key)).toEqual(["a", "b"]);
    expect(closing.style()?.height).toBe(60);
    await frame(60);
    expect(motions.closingAfter("g:1")).toEqual([]);
  });

  test("a group opened again while it closes turns round instead of starting over", async () => {
    const { motions, frame } = list();
    const open = [group(), step("a"), step("b"), text("end")];
    const closed = [group({ open: false }), text("end")];
    motions.intendFold("g:1");
    motions.plan(open, closed, true);
    await frame(3);
    motions.intendFold("g:1");
    motions.plan(closed, open, true);
    expect(motions.closingAfter("g:1")).toEqual([]);
    expect(motions.styleOf("a")?.height ?? 30).toBeGreaterThan(5);
  });

  test("a row that arrives grows, one that leaves in the same change shrinks", () => {
    const { motions } = list();
    motions.plan([text("a"), text("b"), text("end")], [text("a"), text("end"), text("c")], true);
    expect(motions.styleOf("c")?.height).toBe(0);
    expect(motions.closingAfter("a")[0].rows.map((row) => row.key)).toEqual(["b"]);
  });

  test("a new last row takes the turn's space over from the row above, so nothing below jumps", () => {
    const { motions } = list();
    motions.plan([{ ...text("a"), gapBelow: true }], [text("a"), { ...text("b"), gapBelow: true }], true);
    expect(motions.styleOf("b")?.height).toBe(8);
  });

  test("a press on Worked, history above, a change that must land and a full preview do not move", () => {
    const { motions } = list();
    motions.intendStill();
    motions.plan([text("end")], [text("end"), text("a")], true);
    expect(motions.styleOf("a")).toBeUndefined();
    motions.plan([text("end")], [text("a"), text("end")], true);
    expect(motions.styleOf("a")).toBeUndefined();
    motions.plan([text("end")], [text("end"), text("a")], false);
    expect(motions.styleOf("a")).toBeUndefined();
    const preview = group({ live: true, more: { hidden: 1, open: false } });
    motions.plan([preview, step("a"), step("b")], [preview, step("b"), step("c")], true);
    expect(motions.styleOf("c")).toBeUndefined();
    expect(motions.closingAfter("g:1")).toEqual([]);
  });
});
