import { describe, expect, test } from "nsh/test";
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from "@openchamber/sdk";

import { readGuestFrameMessage } from "../../src/app/guests/read-message";
import type { FrameValue } from "../../src/host/guest-frame-channel";

const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
const received = (data: FrameValue) => ({ kind: "message" as const, data, ports: [] });

describe("guest frame messages", () => {
  test("a message the SDK schema refuses is dropped without an answer", () => {
    expect(readGuestFrameMessage(received({ channel: "elsewhere", v: 1, type: "hello" }), "acme")).toEqual({ ok: false, reply: null });
    expect(readGuestFrameMessage(received({ ...envelope, type: "no-such-request", id: "r1" }), "acme")).toEqual({ ok: false, reply: null });
    expect(readGuestFrameMessage(received("hello"), "acme")).toEqual({ ok: false, reply: null });
  });

  test("a tracker request the schema refuses is answered with an error, as React answers it", () => {
    const read = readGuestFrameMessage(received({ ...envelope, type: "tracker", id: "t1", payload: { op: "nonsense" } }), "acme");
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.reply).toMatchObject({ type: "result", id: "t1", ok: false, error: "Invalid tracker request." });
  });

  test("an attach request carries the frame's own provider id, whatever the page claimed", () => {
    const read = readGuestFrameMessage(received({ ...envelope, type: "attach", id: "a1", payload: { providerId: "someone-else", id: "42", title: "Issue", url: "https://example.com/42" } }), "acme");
    expect(read.ok).toBe(true);
    if (!read.ok || read.message.type !== "attach") throw new Error("not an attach request");
    expect(read.message.payload.providerId).toBe("acme");
  });

  test("a valid hello passes through unchanged", () => {
    const read = readGuestFrameMessage(received({ ...envelope, type: "hello" }), "acme");
    expect(read).toMatchObject({ ok: true, message: { type: "hello" } });
  });
});
