import { afterEach, beforeEach, expect, jest, spyOn, test } from "bun:test";
import { DesktopSsh } from "openchamber-native";

import { NativeEvents } from "../../src/desktop/native-events";

let phase = "ready";
let asked = 0;
const status = spyOn(DesktopSsh, "status");

beforeEach(() => {
  jest.useFakeTimers();
  asked = 0;
  status.mockImplementation((id) => {
    asked += 1;
    return JSON.stringify([{ id, phase }]);
  });
});
afterEach(() => { jest.useRealTimers(); });

test("a connection lost after a working day is still told, by one watcher", () => {
  const told: string[] = [];
  const events = new NativeEvents((_, detail) => { told.push(JSON.stringify(detail)); });
  phase = "ready";
  events.watchSsh("box");
  events.watchSsh("box");
  jest.advanceTimersByTime(8 * 60 * 60_000);
  expect(told).toHaveLength(2);
  expect(asked).toBeLessThan(2_900);

  phase = "error";
  jest.advanceTimersByTime(10_000);
  expect(JSON.parse(told.at(-1) ?? "null")).toEqual({ id: "box", phase: "error" });

  asked = 0;
  jest.advanceTimersByTime(60_000);
  expect(asked).toBe(0);
});
