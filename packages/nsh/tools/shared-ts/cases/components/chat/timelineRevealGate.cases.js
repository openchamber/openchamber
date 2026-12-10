import { describe, expect, test } from "bun:test";
import { createTimelineRevealGate } from "@/components/chat/timelineRevealGate";

describe("createTimelineRevealGate", () => {
  test("fresh gate", () => {
    const gate = createTimelineRevealGate();
    expect(gate.holds);
    expect(gate.capMs);
    expect(gate.onEmpty);
  });
  test("hold and release while open", () => {
    const gate = createTimelineRevealGate();
    const calls = [];
    gate.onEmpty = () => calls.push("empty");
    const release = gate.hold();
    expect(release instanceof Function);
    expect(gate.holds);
    release?.();
    expect(gate.holds);
    expect(calls);
  });
  test("double release counts once", () => {
    const gate = createTimelineRevealGate();
    const a = gate.hold();
    const b = gate.hold();
    expect(gate.holds);
    a?.();
    a?.();
    expect(gate.holds);
    b?.();
    expect(gate.holds);
  });
  test("closed gate refuses holds", () => {
    const gate = createTimelineRevealGate();
    gate.close();
    expect(gate.hold());
    expect(gate.holds);
  });
  test("last release after close fires onEmpty", () => {
    const gate = createTimelineRevealGate();
    const calls = [];
    gate.onEmpty = () => calls.push(gate.holds);
    const a = gate.hold();
    const b = gate.hold();
    gate.close();
    a?.();
    expect(calls);
    b?.();
    expect(calls);
    b?.();
    expect(calls);
  });
  test("release after close without onEmpty", () => {
    const gate = createTimelineRevealGate();
    const a = gate.hold();
    gate.close();
    a?.();
    expect(gate.holds);
  });
  test("extendCap grows only", () => {
    const gate = createTimelineRevealGate();
    gate.extendCap(100);
    expect(gate.capMs);
    gate.extendCap(400);
    expect(gate.capMs);
    gate.extendCap(300);
    expect(gate.capMs);
    gate.extendCap(-1);
    expect(gate.capMs);
    gate.extendCap(0);
    expect(gate.capMs);
  });
  test("extendCap ignored after close", () => {
    const gate = createTimelineRevealGate();
    gate.close();
    gate.extendCap(1000);
    expect(gate.capMs);
  });
  test("reopen resets cap and accepts holds", () => {
    const gate = createTimelineRevealGate();
    gate.extendCap(900);
    gate.close();
    expect(gate.hold());
    gate.reopen();
    expect(gate.capMs);
    const release = gate.hold();
    expect(gate.holds);
    release?.();
    expect(gate.holds);
  });
  test("hold from before close released after reopen", () => {
    const gate = createTimelineRevealGate();
    const calls = [];
    gate.onEmpty = () => calls.push("empty");
    const release = gate.hold();
    gate.close();
    gate.reopen();
    release?.();
    expect(calls);
    expect(gate.holds);
  });
  test("NaN and Infinity caps", () => {
    const gate = createTimelineRevealGate();
    gate.extendCap(Number.POSITIVE_INFINITY);
    expect(gate.capMs);
    const other = createTimelineRevealGate();
    other.extendCap(Number.NaN);
    expect(other.capMs);
  });
});
