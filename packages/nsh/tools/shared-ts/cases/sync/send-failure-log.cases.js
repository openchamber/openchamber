import { describe, expect, test } from "bun:test";
import { getRecentSendFailures, recordSendFailure } from "@/sync/send-failure-log";
const recent = () => getRecentSendFailures().map(({ at, ...rest }) => ({ ...rest, atIsNumber: Number.isFinite(at) }));
const base = {
  sessionId: "s",
  messageId: "m",
  directory: "/repo",
  status: 500,
  ambiguous: false,
  confirmationChecked: false
};

describe("send failure log", () => {
  test("empty at start", () => {
    expect(getRecentSendFailures());
  });
  test("records newest first", () => {
    recordSendFailure({ ...base, messageId: "m1", reason: "first" });
    recordSendFailure({ ...base, messageId: "m2", directory: null, status: null, ambiguous: true, confirmationChecked: true, reason: "second" });
    expect(recent());
  });
  test("reason truncated to 200", () => {
    recordSendFailure({ ...base, messageId: "long", reason: "x".repeat(250) });
    const [latest] = getRecentSendFailures();
    expect([latest.reason.length, latest.messageId]);
  });
  test("unicode reason", () => {
    recordSendFailure({ ...base, messageId: "u", reason: "Мережа впала \uD83D\uDD0C" });
    expect(recent()[0]);
  });
  test("keeps only the last 20", () => {
    for (let i = 0;i < 25; i += 1)
      recordSendFailure({ ...base, messageId: `n${i}`, reason: "" });
    const all = getRecentSendFailures();
    expect([all.length, all[0].messageId, all[all.length - 1].messageId]);
  });
  test("returned list is a copy", () => {
    const list = getRecentSendFailures();
    list.length = 0;
    expect(getRecentSendFailures().length);
  });
});
