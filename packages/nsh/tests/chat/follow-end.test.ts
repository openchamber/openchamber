import { expect, test } from "bun:test";

import { createEndFollow, type EndGeometry } from "../../src/chat/follow-end";

function reader(options: { running?: boolean; reply?: { top: number; height: () => number }; pinned?: boolean } = {}) {
  let time = 0;
  let frames: ((time: number) => void)[] = [];
  let running = options.running ?? true;
  let content = 1000;
  let keeps = true;
  const list = { scroll: 400, viewport: 600, footer: 100 };
  const seen: number[] = [];
  let reads = 0;
  let duringRead: (() => void) | null = null;
  let waits: { at: number; run: () => void }[] = [];
  const atEnd: boolean[] = [];
  const geometry = (key: string | null): EndGeometry => ({
    scroll: list.scroll,
    end: Math.max(0, content - list.viewport),
    viewport: list.viewport,
    footer: list.footer,
    hiddenBelow: content - list.footer - list.scroll - list.viewport + list.footer,
    reply: options.reply && key !== null ? { key, top: options.reply.top, bottom: options.reply.top + options.reply.height() } : null,
  });
  const follow = createEndFollow({
    read: async (key) => {
      reads += 1;
      const measured = geometry(key);
      duringRead?.();
      duringRead = null;
      return measured;
    },
    scrollTo: (offset) => {
      list.scroll = Math.max(0, Math.min(offset, content - list.viewport));
      seen.push(list.scroll);
    },
    scrollToEnd: () => {
      list.scroll = content - list.viewport;
    },
    streamingReply: () => (options.reply && running ? "reply" : null),
    running: () => running,
    keepEnd: (next) => { keeps = next; },
    pinned: options.pinned,
    onAtEndChange: (next) => atEnd.push(next),
    now: () => time,
    after: (ms, run) => {
      const wait = { at: time + ms, run };
      waits.push(wait);
      return () => { waits = waits.filter((other) => other !== wait); };
    },
    nextFrame: (run) => {
      frames.push(run);
      return () => { frames = frames.filter((frame) => frame !== run); };
    },
  });
  const settle = async (count = 120) => {
    for (let i = 0; i < count; i += 1) {
      time += 16;
      const ended = waits.filter((wait) => wait.at <= time);
      waits = waits.filter((wait) => wait.at > time);
      for (const wait of ended) wait.run();
      const due = frames;
      frames = [];
      for (const frame of due) frame(time);
      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    }
  };
  const scrollBy = (delta: number) => {
    list.scroll = Math.max(0, Math.min(list.scroll + delta, content - list.viewport));
    follow.scrolled({ offset: list.scroll, content, viewport: list.viewport });
  };
  return {
    follow, list, seen, atEnd, settle, scrollBy,
    grow(by: number) {
      content += by;
      if (keeps) list.scroll = content - list.viewport;
      follow.grew(by);
    },
    stop() {
      running = false;
      follow.runningChanged();
    },
    reads: () => reads,
    whileReading: (run: () => void) => { duringRead = run; },
    below: () => content - list.viewport - list.scroll,
  };
}

test("a growing reply never leaves the end behind, and nothing scrolls step by step", async () => {
  const page = reader({ reply: { top: 900, height: () => 100 } });
  page.follow.runningChanged();
  for (let i = 0; i < 20; i += 1) {
    page.grow(6);
    expect(page.below()).toBe(0);
    await page.settle(1);
  }
  expect(page.seen).toEqual([]);
  expect(page.atEnd).toEqual([]);
});

test("a reply growing frame by frame stops at its start without passing it", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  let furthest = 0;
  for (let i = 0; i < 40; i += 1) {
    height += 40;
    page.grow(40);
    furthest = Math.max(furthest, page.list.scroll);
    await page.settle(1);
    furthest = Math.max(furthest, page.list.scroll);
  }
  expect(furthest).toBe(884);
  expect(page.atEnd).toEqual([false]);
});

test("a scroll report from before the last growth does not release the reader", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  for (let i = 0; i < 30; i += 1) {
    const before = page.list.scroll;
    height += 40;
    page.grow(40);
    await page.settle(1);
    page.follow.scrolled({ offset: before, content: 900 + height, viewport: page.list.viewport });
    await page.settle(1);
  }
  expect(page.list.scroll).toBe(884);
  expect(page.atEnd).toEqual([false]);
});

test("a reply whose first block is taller than the screen still stops at its start", async () => {
  let height = 0;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  height = 1000;
  page.grow(1000);
  await page.settle(2);
  expect(page.list.scroll).toBe(884);
  expect(page.atEnd).toEqual([false]);
});

test("the follow stops at the start of a reply taller than the screen", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  for (let i = 0; i < 10; i += 1) {
    height += 100;
    page.grow(100);
    await page.settle(40);
  }
  expect(page.list.scroll).toBe(884);
  expect(page.atEnd).toEqual([false]);
  page.follow.toEnd();
  await page.settle(5);
  height += 100;
  page.grow(100);
  await page.settle();
  expect(page.below()).toBe(0);
});

test("a scroll up keeps the place until the reader comes back to the end", async () => {
  const page = reader();
  page.follow.runningChanged();
  await page.settle(3);
  page.follow.wheel(-150);
  page.scrollBy(-150);
  expect(page.atEnd).toEqual([false]);
  page.grow(200);
  await page.settle();
  expect(page.list.scroll).toBe(250);
  page.follow.wheel(900);
  page.scrollBy(900);
  page.grow(200);
  await page.settle();
  expect(page.below()).toBe(0);
  expect(page.atEnd).toEqual([false, true]);
});

test("an opened row stays where it was, and closing it follows the end again", async () => {
  const page = reader();
  page.follow.runningChanged();
  await page.settle(3);
  page.scrollBy(0);
  page.follow.expand();
  page.grow(300);
  await page.settle();
  expect(page.list.scroll).toBe(400);
  expect(page.atEnd).toEqual([false]);
  page.grow(-300);
  await page.settle();
  page.grow(80);
  await page.settle();
  expect(page.below()).toBe(0);
});

test("growth at rest keeps the end at once", async () => {
  const page = reader({ running: false });
  page.grow(200);
  expect(page.below()).toBe(0);
  expect(page.seen).toEqual([]);
});

test("a message sent from further up brings the reader to the end", async () => {
  const page = reader({ running: false });
  page.follow.release();
  page.scrollBy(-300);
  page.follow.sent();
  expect(page.below()).toBe(0);
  await page.settle(3);
  page.grow(120);
  expect(page.below()).toBe(0);
  expect(page.seen).toEqual([]);
});

test("a pinned transcript keeps the end of a tall reply", async () => {
  let height = 100;
  const page = reader({ pinned: true, reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  for (let i = 0; i < 10; i += 1) {
    height += 100;
    page.grow(100);
    await page.settle(5);
    expect(page.below()).toBe(0);
  }
  expect(page.seen).toEqual([]);
  expect(page.atEnd).toEqual([]);
});

test("the old end reported after a jump up is no arrival at the end", async () => {
  const page = reader({ running: false });
  page.follow.release();
  page.list.scroll = 100;
  page.follow.scrolled({ offset: 900, content: 1000, viewport: 600 });
  page.grow(200);
  await page.settle();
  expect(page.list.scroll).toBe(100);
});

test("the chat's own jump to the end, reported after a jump up, does not pull the reader back while a turn works", async () => {
  const page = reader();
  page.follow.toEnd();
  page.follow.release();
  page.list.scroll = 50;
  page.follow.scrolled({ offset: 400, content: 1000, viewport: 600 });
  await page.settle();
  expect(page.list.scroll).toBe(50);
  page.scrollBy(1000);
  page.grow(300);
  await page.settle();
  expect(page.below()).toBe(0);
});

test("a jump that lands at the end keeps following it, though the report came from the chat's own jump", async () => {
  const page = reader({ running: false });
  page.follow.toEnd();
  page.follow.release();
  page.scrollBy(0);
  await page.settle();
  page.grow(300);
  await page.settle();
  expect(page.below()).toBe(0);
});

test("a chat shorter than its viewport is at the end", async () => {
  const page = reader({ running: false });
  page.follow.release();
  page.follow.scrolled({ offset: 0, content: 1000, viewport: 600 });
  page.follow.scrolled({ offset: 0, content: 300, viewport: 600 });
  await page.settle();
  expect(page.atEnd).toEqual([false, true]);
});

test("a reply that nearly fills the screen still rises in the layout that grows it", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  while (page.list.scroll < 780) {
    height += 20;
    page.grow(20);
    expect(page.below()).toBe(0);
    await page.settle(1);
  }
  expect(page.seen).toEqual([]);
});

test("content that grows long after a turn ended close to the reply's start is still followed", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  while (page.list.scroll < 840) {
    height += 20;
    page.grow(20);
    await page.settle(3);
  }
  page.stop();
  await page.settle(120);
  page.grow(60);
  await page.settle();
  expect(page.below()).toBe(0);
});

test("a list that is shorter for one layout does not release the reader", async () => {
  const page = reader();
  page.follow.runningChanged();
  await page.settle(3);
  page.scrollBy(0);
  page.follow.grew(-86);
  page.scrollBy(-86);
  expect(page.below()).toBe(0);
  page.grow(200);
  await page.settle();
  expect(page.below()).toBe(0);
  expect(page.atEnd).toEqual([]);
});

test("texts laid out anew at another size do not release the reader", async () => {
  const page = reader({ running: false });
  await page.settle(3);
  page.scrollBy(0);
  page.follow.relaid();
  await page.settle(30);
  page.scrollBy(-86);
  expect(page.below()).toBe(0);
  page.grow(200);
  await page.settle();
  expect(page.below()).toBe(0);
  expect(page.atEnd).toEqual([]);
});

test("a reader who left the end stays there when the texts are laid out anew", async () => {
  const page = reader({ running: false });
  page.scrollBy(0);
  page.scrollBy(-200);
  await page.settle();
  page.follow.relaid();
  await page.settle();
  expect(page.list.scroll).toBe(200);
});

test("a scrollbar dragged up long after a row got shorter releases the reader", async () => {
  const page = reader();
  page.follow.runningChanged();
  page.scrollBy(0);
  page.follow.grew(-86);
  await page.settle(30);
  page.scrollBy(-86);
  page.grow(200);
  await page.settle();
  expect(page.list.scroll).toBe(314);
  expect(page.atEnd).toEqual([false]);
});

test("the last stretch before a reply's stop is followed in the layout that grows it", async () => {
  let height = 100;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  while (page.list.scroll < 800) {
    height += 20;
    page.grow(20);
    await page.settle(1);
  }
  while (page.list.scroll < 880) {
    height += 20;
    page.grow(20);
    expect(Math.min(page.below(), 884 - page.list.scroll)).toBe(0);
    await page.settle(1);
  }
  height += 20;
  page.grow(20);
  expect(page.list.scroll).toBe(884);
  await page.settle();
  expect(page.list.scroll).toBe(884);
});

test("a followed reply past its stop is not measured on every frame it grows", async () => {
  let height = 1000;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  page.follow.toEnd();
  page.grow(1);
  await page.settle(60);
  const before = page.reads();
  for (let i = 0; i < 60; i += 1) {
    height += 4;
    page.grow(4);
    expect(page.below()).toBe(0);
    await page.settle(1);
  }
  expect(page.reads() - before).toBeLessThanOrEqual(5);
  expect(page.atEnd).toEqual([]);
});

test("a reply far from its stop is measured again before it gets there, and stops", async () => {
  let height = 20;
  const page = reader({ reply: { top: 1300, height: () => height } });
  page.follow.runningChanged();
  page.grow(320);
  await page.settle(2);
  const before = page.reads();
  let furthest = 0;
  for (let i = 0; i < 20; i += 1) {
    height += 8;
    page.grow(8);
    await page.settle(1);
  }
  expect(page.reads() - before).toBeLessThanOrEqual(2);
  for (let i = 0; i < 120; i += 1) {
    height += 8;
    page.grow(8);
    furthest = Math.max(furthest, page.list.scroll);
    await page.settle(1);
    furthest = Math.max(furthest, page.list.scroll);
  }
  expect(furthest).toBe(1284);
  expect(page.atEnd).toEqual([false]);
});

test("an end the list lost is found again while the reply goes on growing", async () => {
  let height = 1000;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  page.follow.toEnd();
  page.grow(1);
  await page.settle(2);
  page.list.scroll -= 60;
  page.follow.grew(0);
  await page.settle(20);
  expect(page.below()).toBe(0);
});

test("a slow wheel up releases the reader while the reply grows faster than the wheel turns", async () => {
  let height = 1000;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  page.follow.toEnd();
  page.grow(1);
  await page.settle(60);
  page.scrollBy(0);
  height += 30;
  page.grow(30);
  page.follow.wheel(-15);
  page.list.scroll -= 15;
  const place = page.list.scroll;
  height += 6;
  page.grow(6);
  await page.settle(20);
  page.grow(100);
  await page.settle(20);
  expect(page.list.scroll).toBe(place);
});

test("a wheel that turns a box inside the reply does not stop the follow", async () => {
  let height = 1000;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  page.follow.toEnd();
  page.grow(1);
  await page.settle(60);
  height += 30;
  page.grow(30);
  page.follow.wheel(-15);
  height += 6;
  page.grow(6);
  await page.settle(20);
  expect(page.below()).toBe(0);
});

test("a block that arrives during a measurement still counts towards the reply's stop", async () => {
  let height = 20;
  const page = reader({ reply: { top: 1300, height: () => height } });
  page.follow.runningChanged();
  page.grow(320);
  page.whileReading(() => {
    height += 400;
    page.grow(400);
  });
  await page.settle(1);
  let furthest = 0;
  for (let i = 0; i < 100; i += 1) {
    height += 8;
    page.grow(8);
    furthest = Math.max(furthest, page.list.scroll);
    await page.settle(1);
  }
  expect(furthest).toBeLessThanOrEqual(1284);
  expect(page.atEnd).toEqual([false]);
});

test("growth just before the follow window closes is still checked", async () => {
  const page = reader();
  page.follow.runningChanged();
  await page.settle(3);
  page.stop();
  await page.settle(58);
  page.grow(20);
  page.list.scroll -= 60;
  await page.settle(20);
  expect(page.below()).toBe(0);
});

async function followedPastItsStop() {
  let height = 1000;
  const page = reader({ reply: { top: 900, height: () => height } });
  page.follow.runningChanged();
  page.follow.toEnd();
  page.grow(1);
  await page.settle(60);
  page.scrollBy(0);
  const grow = (by: number) => {
    height += by;
    page.grow(by);
  };
  return { page, grow };
}

test("a reply that pauses exactly where its stop comes near is not measured again and again", async () => {
  const page = reader({ reply: { top: 1112, height: () => 200 } });
  page.follow.runningChanged();
  page.grow(600);
  await page.settle(3);
  const before = page.reads();
  await page.settle(60);
  expect(1112 - 16 - (1600 - 600)).toBe(96);
  expect(page.reads() - before).toBeLessThanOrEqual(1);
});

test("a cell that takes another row does not undo a wheel up", async () => {
  const { page } = await followedPastItsStop();
  page.follow.wheel(-15);
  page.list.scroll -= 15;
  const place = page.list.scroll;
  page.follow.grew(200, false);
  await page.settle(20);
  expect(page.list.scroll).toBe(place);
});

test("growth while the wheel is being checked does not undo it", async () => {
  const { page, grow } = await followedPastItsStop();
  page.follow.wheel(-15);
  page.list.scroll -= 15;
  const place = page.list.scroll;
  page.whileReading(() => grow(30));
  await page.settle(20);
  expect(page.list.scroll).toBe(place);
});

test("a row that arrives after a slow wheel up does not pull the reader back", async () => {
  const { page, grow } = await followedPastItsStop();
  grow(30);
  page.follow.wheel(-15);
  page.list.scroll -= 15;
  const place = page.list.scroll;
  page.follow.grew();
  await page.settle(20);
  expect(page.list.scroll).toBe(place);
});
