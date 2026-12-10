import { describe, expect, test } from "bun:test";
import { notifyStreamGap, streamGapRevision, subscribeStreamGap } from "@/sync/stream-gap";

describe("stream gap", () => {
  test("revision counts notifications with or without listeners", () => {
    const start = streamGapRevision();
    notifyStreamGap("a");
    notifyStreamGap("b");
    expect(streamGapRevision() - start);
  });
  test("listeners receive runtime keys until unsubscribed", () => {
    const calls = [];
    const stopA = subscribeStreamGap((key) => calls.push(`a:${key}`));
    const stopB = subscribeStreamGap((key) => calls.push(`b:${key}`));
    notifyStreamGap("local");
    stopA();
    notifyStreamGap("");
    stopB();
    stopB();
    notifyStreamGap("none");
    expect(calls);
  });
  test("revision is visible inside a listener", () => {
    const seen = [];
    const start = streamGapRevision();
    const stop = subscribeStreamGap(() => seen.push(streamGapRevision() - start));
    notifyStreamGap("x");
    notifyStreamGap("y");
    stop();
    expect(seen);
  });
});
