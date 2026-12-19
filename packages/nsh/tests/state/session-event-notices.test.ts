import { describe, expect, test } from "nsh/test";
import type { SessionEventNotice } from "openchamber-native";

import { noticeEvents } from "../../src/state/session-event-notices";

const AT = 1_700_000_000_000;
const notice = (kind: string, data: { title?: string; error?: { type: string; message: string } } = {}): SessionEventNotice => ({
  kind, data: JSON.stringify({ sessionID: "ses_a", eventCreated: AT, eventLocation: { directory: "/work/app" }, ...data }),
});
const read = (value: SessionEventNotice) => noticeEvents(value).map(({ directory, event }) => ({ directory, type: event.type, text: JSON.stringify(event.properties) }));

describe("a native session event as the shared stores read it", () => {
  test("a rename names its session, its directory and its new title", () => {
    const events = read(notice("session.renamed", { title: "New name" }));
    expect(events.length > 0).toBe(true);
    for (const event of events) expect(event.directory).toBe("/work/app");
    expect(events.some(({ text }) => text.includes("ses_a") && text.includes("New name"))).toBe(true);
  });

  test("a started turn is busy, and a failed one carries its outcome and the server's time", () => {
    const started = read(notice("session.execution.started"));
    expect(started.some(({ type, text }) => type === "session.status" && text.includes("busy"))).toBe(true);
    const failed = read(notice("session.execution.failed", { error: { type: "unknown", message: "No" } }));
    expect(failed.some(({ type, text }) => type === "session.patched" && text.includes('"outcome":"failed"') && text.includes(String(AT)))).toBe(true);
  });

  test("a request to the user names its session and itself, asked and settled", () => {
    const request = (kind: string, data: Record<string, string | string[]>) => read({ kind, data: JSON.stringify({ eventCreated: AT, eventLocation: { directory: "/work/app" }, ...data }) });
    const [asked] = request("permission.asked", { id: "per_1", sessionID: "ses_a", action: "bash", resources: ["git status"] });
    expect(asked?.type).toBe("permission.asked");
    expect(asked?.directory).toBe("/work/app");
    expect(asked?.text.includes("per_1")).toBe(true);
    expect(request("permission.replied", { sessionID: "ses_a", requestID: "per_1", reply: "once" })[0]?.type).toBe("permission.replied");
    expect(request("form.cancelled", { sessionID: "ses_a", id: "frm_1" })[0]?.type).toBe("form.settled");
  });

  test("a waiting page of the control stream is read from its properties", () => {
    const [waiting] = read({ kind: "openchamber:page-waiting", data: JSON.stringify({ sessionID: "ses_a", directory: "/work/app", page: { id: "page-1", title: "Pick" } }) });
    expect(waiting?.type).toBe("openchamber.page-waiting");
    expect(waiting?.text.includes("page-1")).toBe(true);
  });

  test("data that is not an event's gives nothing", () => {
    expect(read({ kind: "session.renamed", data: "[]" })).toEqual([]);
    expect(read({ kind: "session.unknown", data: "{}" })).toEqual([]);
  });
});
