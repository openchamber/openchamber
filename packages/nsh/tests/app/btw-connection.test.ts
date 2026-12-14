import { describe, expect, test } from "nsh/test";

import { ConnectionLostError } from "@/sync/connection-lost-error";

import { waitForConnection } from "../../src/app/btw/btw-actions";

const failure = async (waiting: Promise<void>): Promise<unknown> => {
  try {
    await waiting;
    return null;
  } catch (error) {
    return error;
  }
};

describe("a btw fork asked for while the server is away", () => {
  test("waits for a connection that comes back within the grace", async () => {
    let state = "down";
    setTimeout(() => { state = "open"; }, 150);
    expect(await failure(waitForConnection(() => ({ state, error: "" }), 1000))).toBe(null);
  });

  test("fails as React's does once the grace runs out", async () => {
    const lost = await failure(waitForConnection(() => ({ state: "down", error: "socket closed" }), 200));
    expect(lost instanceof ConnectionLostError).toBe(true);
    expect(lost instanceof Error ? lost.message : "").toContain("socket closed");
    const never = await failure(waitForConnection(() => ({ state: "connecting", error: "" }), 0));
    expect(never instanceof Error ? never.message : "").toContain("never connected");
  });
});
