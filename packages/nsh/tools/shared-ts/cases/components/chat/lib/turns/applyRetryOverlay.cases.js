import { describe, expect, test } from "bun:test";
import { applyRetryOverlay } from "@/components/chat/lib/turns/applyRetryOverlay";
const user = (id, extra = {}) => ({ info: { id, sessionID: "s1", role: "user", time: { created: 1 }, ...extra }, parts: [] });
const assistant = (id, extra = {}) => ({ info: { id, sessionID: "s1", role: "assistant", time: { created: 2 }, ...extra }, parts: [] });
const overlay = (value) => value;
const notice = { message: "Rate limited, retrying", confirmedAt: 500, fallbackTimestamp: 400 };
const retryError = { name: "APIError", data: { message: "x" } };
const run = (messages, value) => {
  const result = applyRetryOverlay(messages, value);
  return { same: result === messages, result };
};

describe("applyRetryOverlay", () => {
  test("null overlay", () => {
    expect(run([user("u1")], null));
  });
  test("overlay without session", () => {
    expect(run([user("u1")], overlay({ sessionId: "", lastIdleAt: null, notice })));
  });
  test("no user message", () => {
    expect(run([assistant("a1")], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("empty list", () => {
    expect(run([], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("clientRole wins over role", () => {
    const msg = { info: { id: "u1", sessionID: "s1", role: "assistant", clientRole: "user", time: { created: 1 } }, parts: [] };
    expect(run([msg], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("synthetic notice after the last user", () => {
    expect(run([user("u0"), assistant("a0"), user("u1")], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("synthetic notice with fallback timestamp", () => {
    expect(run([user("u1")], overlay({ sessionId: "s1", lastIdleAt: null, notice: { message: "m", confirmedAt: null, fallbackTimestamp: 77 } })));
  });
  test("synthetic notice with no timestamps", () => {
    expect(run([user("u1")], overlay({ sessionId: "s1", lastIdleAt: null, notice: { message: "m", confirmedAt: null, fallbackTimestamp: null } })));
  });
  test("no notice and no assistant", () => {
    expect(run([user("u1")], overlay({ sessionId: "s1", lastIdleAt: null, notice: null })));
  });
  test("notice put on existing assistant", () => {
    expect(run([user("u1"), assistant("a1")], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("existing assistant with error keeps it", () => {
    expect(run([user("u1"), assistant("a1", { error: { name: "X" } })], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("retried assistant error is cleared, null idle", () => {
    expect(run([user("u1"), assistant("a1", { retry: { at: 10 }, error: retryError })], overlay({ sessionId: "s1", lastIdleAt: null, notice: null })));
  });
  test("retried assistant after idle, completed time", () => {
    expect(run([user("u1"), assistant("a1", { retry: { at: 10 }, error: retryError, time: { created: 2, completed: 300 } })], overlay({ sessionId: "s1", lastIdleAt: 200, notice })));
  });
  test("retried assistant before idle, uses retry.at", () => {
    expect(run([user("u1"), assistant("a1", { retry: { at: 100 }, error: retryError })], overlay({ sessionId: "s1", lastIdleAt: 200, notice })));
  });
  test("retried assistant at exactly idle", () => {
    expect(run([user("u1"), assistant("a1", { retry: { at: 200 }, error: retryError })], overlay({ sessionId: "s1", lastIdleAt: 200, notice: null })));
  });
  test("retried assistant of another session", () => {
    expect(run([user("u1"), assistant("a1", { sessionID: "s2", retry: { at: 10 }, error: retryError })], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("assistant before last user is ignored", () => {
    expect(run([user("u0"), assistant("a0", { retry: { at: 10 }, error: retryError }), user("u1")], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
  test("picks the last assistant after user", () => {
    expect(run([user("u1"), assistant("a1"), assistant("a2"), { info: { id: "x", role: "tool" }, parts: [] }], overlay({ sessionId: "s1", lastIdleAt: null, notice })));
  });
});
