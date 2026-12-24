import { afterEach, beforeEach, expect, test } from "nsh/test";

import { dismissToast, setToasterExpanded, toast, toasterOf, toastTimeLeft } from "../../src/ui/toast";

const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, performance: globalThis.performance, Date: globalThis.Date };
let now = 0;
let nextTimer = 0;
let timers = new Map<number, { at: number; run: () => void }>();
let stacks = 0;
let toasterId = "";

beforeEach(() => {
  now = 1000;
  timers = new Map();
  toasterId = `toast-timer-${++stacks}`;
  Object.assign(globalThis, {
    performance: { now: () => now },
    Date: { now: () => now },
    setTimeout: (run: () => void, wait = 0) => {
      timers.set(++nextTimer, { at: now + wait, run });
      return nextTimer;
    },
    clearTimeout: (id: number) => void timers.delete(id),
  });
});

afterEach(() => {
  dismissToast(undefined, toasterId);
  Object.assign(globalThis, real);
});

function runUntil(end: number, late: number) {
  for (;;) {
    const next = [...timers].sort(([, a], [, b]) => a.at - b.at)[0];
    if (!next || next[1].at + late > end) break;
    timers.delete(next[0]);
    now = Math.max(now, next[1].at + late);
    next[1].run();
  }
  now = end;
}

const closing = (id: string) => toasterOf(toasterId).manager.entries().find((entry) => entry.id === id)?.status === "ending";

test("a toast closes on time while the page answers every timer late", () => {
  const id = toast.success("Saved", { toasterId });
  runUntil(4900, 200);
  expect(closing(id)).toBe(false);
  runUntil(5700, 200);
  expect(closing(id)).toBe(true);
});

test("a second toast shown while the first one's timer is overdue does not lengthen the first", () => {
  const first = toast.success("Saved", { toasterId });
  runUntil(1100, 0);
  now = 4000;
  const second = toast.success("Copied", { toasterId });
  runUntil(5100, 0);
  expect(closing(first)).toBe(true);
  expect(closing(second)).toBe(false);
  runUntil(8100, 0);
  expect(closing(second)).toBe(true);
});

test("work that blocks the page right after a toast is asked for does not use up its time", () => {
  const id = toast.success("Saved", { toasterId });
  now = 6000;
  runUntil(9900, 0);
  expect(closing(id)).toBe(false);
  runUntil(10100, 0);
  expect(closing(id)).toBe(true);
});

test("time under the pointer is not counted, however late the timers are", () => {
  const id = toast.success("Saved", { toasterId });
  runUntil(3000, 100);
  setToasterExpanded(toasterOf(toasterId), true);
  runUntil(20_000, 100);
  setToasterExpanded(toasterOf(toasterId), false);
  runUntil(21_900, 100);
  expect(closing(id)).toBe(false);
  runUntil(22_400, 100);
  expect(closing(id)).toBe(true);
});

test("the ring is told the time that is really left, blocked page or not", () => {
  const id = toast.success("Saved", { toasterId });
  expect(toastTimeLeft(id, toasterId)).toBe(4000);
  runUntil(1001, 0);
  now = 3501;
  expect(toastTimeLeft(id, toasterId)).toBe(1500);
  setToasterExpanded(toasterOf(toasterId), true);
  now = 9000;
  expect(toastTimeLeft(id, toasterId)).toBe(1500);
});
