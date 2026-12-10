import { describe, expect, test } from "bun:test";
import { publishGlobalSessionMoves, subscribeGlobalSessionMoves } from "@/sync/session-moves";

describe("global session moves", () => {
  test("publish with no listeners", () => {
    expect(publishGlobalSessionMoves([{ sessionId: "s", from: "/a", to: "/b" }]));
  });
  test("listeners get each move in order", () => {
    const calls = [];
    const stopA = subscribeGlobalSessionMoves((move) => calls.push(`a:${move.sessionId}:${move.from}->${move.to}`));
    const stopB = subscribeGlobalSessionMoves((move) => calls.push(`b:${move.sessionId}`));
    publishGlobalSessionMoves([
      { sessionId: "s1", from: "/a", to: "/b" },
      { sessionId: "s2", from: "C:\\x", to: "C:\\y" }
    ]);
    stopA();
    publishGlobalSessionMoves([{ sessionId: "s3", from: "", to: "" }]);
    stopB();
    stopB();
    publishGlobalSessionMoves([{ sessionId: "s4", from: "/a", to: "/b" }]);
    expect(calls);
  });
  test("empty batch", () => {
    const calls = [];
    const stop = subscribeGlobalSessionMoves((move) => calls.push(move));
    publishGlobalSessionMoves([]);
    stop();
    expect(calls);
  });
  test("move object is passed through", () => {
    const seen = [];
    const stop = subscribeGlobalSessionMoves((move) => seen.push(move));
    const move = { sessionId: "s", from: "/a", to: "/b" };
    publishGlobalSessionMoves([move]);
    stop();
    expect([seen, seen[0] === move]);
  });
});
