import { describe, expect, test } from "bun:test";
import { LIVE_STATUS_TTL_MS, getRuntimeLiveStatusSeed, rememberRuntimeLiveStatus } from "@/sync/runtime-live-memory";
const busy = { type: "busy" };
const idle = { type: "idle" };
const seed = (runtimeKey, directory) => {
  const entry = getRuntimeLiveStatusSeed(runtimeKey, directory);
  if (!entry)
    return entry;
  const { expiresAt, ...rest } = entry;
  return { ...rest, expiresAtIsNumber: Number.isFinite(expiresAt) };
};

describe("LIVE_STATUS_TTL_MS", () => {
  test("value", () => {
    expect(LIVE_STATUS_TTL_MS);
  });
});

describe("runtime live status memory", () => {
  test("unknown entry", () => {
    expect(seed("r0", "/none"));
  });
  test("remember and read", () => {
    rememberRuntimeLiveStatus({ runtimeKey: "r1", directory: "/a", sessionId: "s1", status: busy });
    expect(seed("r1", "/a"));
    expect([seed("r1", "/b"), seed("r2", "/a")]);
  });
  test("later status replaces earlier for the same directory", () => {
    rememberRuntimeLiveStatus({ runtimeKey: "r3", directory: "/a", sessionId: "s1", status: busy });
    rememberRuntimeLiveStatus({ runtimeKey: "r3", directory: "/a", sessionId: "s2", status: { type: "retry", attempt: 1, message: "m", next: 2 } });
    expect(seed("r3", "/a"));
  });
  test("idle status is ignored", () => {
    rememberRuntimeLiveStatus({ runtimeKey: "r4", directory: "/a", sessionId: "s1", status: idle });
    expect(seed("r4", "/a"));
  });
  test("missing fields are ignored", () => {
    rememberRuntimeLiveStatus({ runtimeKey: "", directory: "/a", sessionId: "s", status: busy });
    rememberRuntimeLiveStatus({ runtimeKey: "r5", directory: null, sessionId: "s", status: busy });
    rememberRuntimeLiveStatus({ runtimeKey: "r5", directory: "/a", sessionId: undefined, status: busy });
    rememberRuntimeLiveStatus({ runtimeKey: "r5", directory: "/a", sessionId: "s", status: null });
    rememberRuntimeLiveStatus({ runtimeKey: "r5", directory: "", sessionId: "", status: undefined });
    expect([seed("", "/a"), seed("r5", "/a"), seed("r5", "")]);
  });
  test("key separator does not collide", () => {
    rememberRuntimeLiveStatus({ runtimeKey: `r6
/x`, directory: "y", sessionId: "s1", status: busy });
    expect([seed("r6", `/x
y`), seed(`r6
/x`, "y")]);
  });
  test("windows directory", () => {
    rememberRuntimeLiveStatus({ runtimeKey: "r7", directory: "C:\\Users\\dev\\repo", sessionId: "s", status: busy });
    expect(seed("r7", "C:\\Users\\dev\\repo"));
  });
});
