import { expect, test } from "nsh/test";

import { createChosenTurn, isNearEnd, readActiveTurn } from "../../src/chat/active-turn";
import type { Row } from "../../src/chat/rows";

const row = (key: string, turnId: string): Row =>
  // SAFETY: `readActiveTurn` reads a row's key and turn only.
  ({ kind: "user", key, turnId }) as Row;
// SAFETY: `readActiveTurn` only measures the views it gets.
const box = (y: number, height = 40) => ({ measure: async () => ({ pagePosition: { x: 0, y }, bounds: { origin: { x: 0, y: 0 }, size: { width: 700, height } } }) }) as never;

const rows = [row("u1", "one"), row("a1", "one"), row("u2", "two"), row("u3", "three"), row("u4", "four")];
const list = box(50, 800);
const read = (places: Record<string, number>, nearEnd = false) =>
  readActiveTurn({ rows, top: 0, nearEnd, list, viewOf: (key) => (key in places ? box(places[key]) : undefined) });

test("the active prompt is the last one that begins above the middle of the chat, as in React", async () => {
  expect(await read({ u1: 60, a1: 120, u2: 449, u3: 460 })).toBe("two");
  expect(await read({ u1: 60, a1: 120, u2: 460, u3: 700 })).toBe("one");
  expect(await read({ u1: 60, a1: 120, u2: 200, u3: 450 })).toBe("three");
});

test("near the end the newest prompt is active, however many are on the screen", async () => {
  expect(await read({ u1: 60, a1: 120, u2: 460 }, true)).toBe("four");
  expect(isNearEnd({ offset: 900, content: 1780, viewport: 800 })).toBe(true);
  expect(isNearEnd({ offset: 800, content: 1781, viewport: 800 })).toBe(false);
});

test("a chosen prompt stays active while the chat settles, though another one starts above the middle", () => {
  let now = 1000;
  const chosen = createChosenTurn(() => now);
  chosen.choose("five");
  expect(chosen.accepts("seven")).toBe(false);
  now += 2499;
  expect(chosen.accepts("seven")).toBe(false);
  now += 1;
  expect(chosen.accepts("seven")).toBe(true);
  chosen.choose("five");
  expect(chosen.accepts("five")).toBe(true);
  expect(chosen.accepts("six")).toBe(true);
});
