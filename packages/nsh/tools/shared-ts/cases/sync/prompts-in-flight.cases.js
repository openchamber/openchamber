import { describe, expect, test } from "bun:test";
import { hasPromptInFlight, trackPromptInFlight, withPromptsInFlight } from "@/sync/prompts-in-flight";
const busy = { type: "busy" };
const idle = { type: "idle" };
const retry = { type: "retry", attempt: 2, message: "x", next: 10 };

describe("trackPromptInFlight", () => {
  test("single prompt released", () => {
    const release = trackPromptInFlight("t1");
    expect(hasPromptInFlight("t1"));
    expect(release());
    expect(hasPromptInFlight("t1"));
  });
  test("started from idle reports on release", () => {
    const release = trackPromptInFlight("t2", true);
    expect([release(), release(), hasPromptInFlight("t2")]);
  });
  test("accepted clears started from idle", () => {
    const release = trackPromptInFlight("t3", true);
    expect(release(true));
  });
  test("two prompts, last release reports", () => {
    const first = trackPromptInFlight("t4", true);
    const second = trackPromptInFlight("t4");
    expect([first(), hasPromptInFlight("t4"), second(), hasPromptInFlight("t4")]);
  });
  test("later prompt from idle sets the flag", () => {
    const first = trackPromptInFlight("t5");
    const second = trackPromptInFlight("t5", true);
    expect([second(), first()]);
  });
  test("accepted early release resets the flag for the rest", () => {
    const first = trackPromptInFlight("t6", true);
    const second = trackPromptInFlight("t6");
    expect([first(true), second()]);
  });
  test("double release does not drop another prompt", () => {
    const first = trackPromptInFlight("t7");
    const second = trackPromptInFlight("t7");
    expect([first(), first(), hasPromptInFlight("t7"), second(), hasPromptInFlight("t7")]);
  });
  test("unknown session", () => {
    expect(hasPromptInFlight("never"));
  });
});

describe("withPromptsInFlight", () => {
  test("nothing in flight returns the same snapshot", () => {
    const snapshot = { a: busy };
    const result = withPromptsInFlight(snapshot, { b: busy, c: idle });
    expect([result, result === snapshot]);
  });
  test("keeps current busy status for in-flight session missing from snapshot", () => {
    const release = trackPromptInFlight("w1");
    const snapshot = { other: busy };
    const result = withPromptsInFlight(snapshot, { w1: retry, other: idle });
    expect([result, result === snapshot, snapshot]);
    release();
  });
  test("idle current status is not kept", () => {
    const release = trackPromptInFlight("w2");
    expect(withPromptsInFlight({}, { w2: idle }));
    release();
  });
  test("snapshot entry wins", () => {
    const release = trackPromptInFlight("w3");
    expect(withPromptsInFlight({ w3: idle }, { w3: busy }));
    release();
  });
  test("several in flight", () => {
    const r1 = trackPromptInFlight("w4");
    const r2 = trackPromptInFlight("w5");
    expect(withPromptsInFlight({}, { w4: busy, w5: retry, w6: busy }));
    r1();
    r2();
  });
  test("empty inputs", () => {
    expect(withPromptsInFlight({}, {}));
  });
});
