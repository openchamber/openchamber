import { expect, test } from "nsh/test";

import { createFrameLoop } from "@/lib/motion/springLoop";

import { createGrowingText } from "../../src/chat/growing-text";

function text(options: { still?: boolean } = {}) {
  let time = 0;
  let due: ((time: number) => void) | null = null;
  const loop = createFrameLoop((run) => {
    due = run;
    return () => { due = null; };
  });
  const growing = createGrowingText({ still: () => options.still ?? false, loop });
  return {
    growing,
    layout: (height: number, width = 700) => growing.laidOut({ width, height }),
    height: () => growing.style()?.height,
    stall(ms: number) { time += ms; },
    run(frames: number) {
      const seen: number[] = [];
      for (let i = 0; i < frames; i += 1) {
        time += 16;
        const run = due;
        due = null;
        run?.(time);
        const height = growing.style()?.height;
        if (height !== undefined) seen.push(height);
      }
      return seen;
    },
  };
}

test("a block that completes while the answer streams opens to its height, never shown in full first", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  expect(page.height()).toBe(100);
  page.layout(180);
  expect(page.height()).toBe(100);
  const seen = page.run(60);
  expect(seen.every((height, at) => at === 0 || height >= seen[at - 1])).toBe(true);
  expect(seen.filter((height) => height > 101 && height < 179).length > 5).toBe(true);
  expect(page.height()).toBe(180);
});

test("text that comes while the box moves is taken in without a jump back", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.layout(180);
  page.run(5);
  const before = page.height() ?? 0;
  page.layout(240);
  const seen = page.run(80);
  expect(seen[0] >= before).toBe(true);
  expect(page.height()).toBe(240);
});

test("a finished answer, another width and another row in the cell take their height at once", () => {
  const page = text();
  page.growing.row("done", false);
  page.layout(100);
  page.layout(180);
  expect(page.height()).toBe(undefined);
  page.growing.row("live", true);
  page.layout(50);
  page.layout(90, 400);
  expect(page.height()).toBe(90);
  page.growing.row("other", true);
  expect(page.height()).toBe(undefined);
});

test("a frame held up by coloring a code block does not make the block jump open", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.layout(250);
  const [first] = page.run(1);
  page.stall(80);
  const [second] = page.run(1);
  expect(second > first).toBe(true);
  expect(second - first < 30).toBe(true);
  page.run(80);
  expect(page.height()).toBe(250);
});
