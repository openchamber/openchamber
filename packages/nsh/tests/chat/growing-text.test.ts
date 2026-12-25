import { expect, test } from "nsh/test";

import { createFrameLoop } from "@/lib/motion/springLoop";

import { createGrowingText } from "../../src/chat/growing-text";

function text(options: { still?: boolean; place?: () => Promise<{ top: number; viewportTop: number; viewportBottom: number }> } = {}) {
  let time = 0;
  let due: ((time: number) => void) | null = null;
  const loop = createFrameLoop((run) => {
    due = run;
    return () => { due = null; };
  });
  const growing = createGrowingText({ still: () => options.still ?? false, place: options.place, loop });
  return {
    growing,
    layout: (height: number, width = 700) => growing.laidOut({ width, height }),
    blockLayout: (index: number, height: number, width = 700) => growing.blockLaidOut({ index, width, height }),
    block: () => growing.block(),
    height: () => growing.style()?.height,
    stall(ms: number) { time += ms; },
    runBlock(frames: number) {
      const seen: number[] = [];
      for (let i = 0; i < frames; i += 1) {
        time += 16;
        const run = due;
        due = null;
        run?.(time);
        const block = growing.block();
        if (block) seen.push(block.height);
      }
      return seen;
    },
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

for (const order of ["answer first", "block first"]) {
  test(`a new last block opens alone, the answer above it neither clipped nor faded (${order})`, () => {
    const page = text();
    page.growing.row("a", true);
    page.layout(100);
    page.blockLayout(1, 40);
    expect(page.height()).toBe(100);
    if (order === "answer first") page.layout(190);
    page.blockLayout(2, 80);
    if (order === "block first") page.layout(190);
    expect(page.height()).toBe(undefined);
    expect(page.block()?.index).toBe(2);
    expect(page.block()?.height).toBe(0);
    page.layout(110);
    const seen = page.runBlock(60);
    expect(seen.every((height, at) => at === 0 || height >= seen[at - 1])).toBe(true);
    expect(seen.filter((height) => height > 1 && height < 79).length > 5).toBe(true);
    page.layout(190);
    page.runBlock(10);
    expect(page.block()).toBe(null);
    expect(page.height()).toBe(190);
  });
}

test("the last block grows from the height it had, and text that comes meanwhile extends it", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.blockLayout(0, 100);
  page.layout(140);
  page.blockLayout(0, 140);
  expect(page.block()?.height).toBe(100);
  const before = page.runBlock(5).at(-1) ?? 0;
  page.blockLayout(0, 200);
  const seen = page.runBlock(80);
  expect(seen[0] >= before).toBe(true);
  expect(Math.round(seen.at(-1) ?? 0) >= 198).toBe(true);
});

test("a block that comes while another opens shows the first whole and opens itself", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.blockLayout(0, 100);
  page.blockLayout(1, 80);
  page.runBlock(4);
  page.blockLayout(2, 60);
  expect(page.block()).toEqual({ index: 2, height: 0, feather: 24 });
});

test("several blocks at once open together with the answer", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.blockLayout(0, 100);
  page.layout(300);
  page.blockLayout(3, 40);
  expect(page.block()).toBe(null);
  expect(page.height()).toBe(100);
  page.run(80);
  expect(page.height()).toBe(300);
});

test("a block below a long answer opens while it is within a screen of the view, and lands at once further down", async () => {
  for (const [bottom, opens] of [[1300, true], [1700, false]] as const) {
    const page = text({ place: async () => ({ top: bottom, viewportTop: 0, viewportBottom: 800 }) });
    page.growing.row("a", true);
    page.layout(3000);
    page.blockLayout(8, 100);
    page.blockLayout(9, 80);
    await Promise.resolve();
    await Promise.resolve();
    page.runBlock(3);
    expect(page.block() !== null).toBe(opens);
  }
});

test("a block that comes with no height yet lands the one that was opening, and opens once it has content", () => {
  const page = text();
  page.growing.row("a", true);
  page.layout(100);
  page.blockLayout(0, 40);
  page.blockLayout(1, 60);
  page.runBlock(4);
  expect(page.block()?.index).toBe(1);
  page.blockLayout(2, 0);
  expect(page.block()).toBe(null);
  page.blockLayout(2, 80);
  expect(page.block()?.index).toBe(2);
  expect(page.block()?.height).toBe(0);
});

test("a block that comes after a table was expanded lands the one that was opening", () => {
  const options = { still: false };
  const page = text(options);
  page.growing.row("a", true);
  page.layout(100);
  page.blockLayout(0, 40);
  page.blockLayout(1, 60);
  page.runBlock(4);
  options.still = true;
  page.blockLayout(2, 80);
  expect(page.block()).toBe(null);
});
