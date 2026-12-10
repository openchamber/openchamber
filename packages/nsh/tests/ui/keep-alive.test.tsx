import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { nextEntries } from "../../src/ui/keep-alive/keep-alive";
import { PROBE_KEY } from "../../harness/probe";

function openKeepAlive(params: Record<string, string> = {}) {
  return open("../../harness/Harness.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { unit: "keep-alive", ...params } } });
}

function calls(app: App): string[] {
  return (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);
}

function connected(app: App): Set<string> {
  const live = new Set<string>();
  for (const call of calls(app)) {
    const [kind, name] = call.split(":");
    if (kind === "connect") live.add(name);
    if (kind === "disconnect") live.delete(name);
  }
  return live;
}

async function instanceOn(app: App, name: string): Promise<string | null> {
  await app.press(`label:Show ${name}`);
  return app.texts().find((text) => text.startsWith(`${name}#`)) ?? null;
}

describe("nextEntries", () => {
  test("moves the key to the most recent end and keeps the capacity", () => {
    expect(nextEntries(["A", "B", "C"], "A", 3, false)).toEqual(["B", "C", "A"]);
    expect(nextEntries(["A", "B", "C"], "D", 3, false)).toEqual(["B", "C", "D"]);
    expect(nextEntries(["A", "B", "C"], "D", 3, true)).toEqual(["A", "B", "C", "D"]);
    expect(nextEntries(["A"], null, 1, false)).toEqual(["A"]);
  });
});

describe("KeepAlive", () => {
  test("retains state while hidden, reconnects on return and shows the latest content", async () => {
    const app = await openKeepAlive();
    await app.type("label:Draft A", " draft");
    await app.press("label:Show B");
    expect(connected(app)).toEqual(new Set(["B"]));
    expect(app.layout("id:entry-A")?.hidden ?? true).toBe(true);
    await app.press("label:Update text");
    await app.press("label:Show A");
    expect(app.value("label:Draft A")).toBe("A draft");
    expect(app.shows("text:A#1")).toBe(true);
    expect(app.shows("id:text-A")).toBe(true);
    expect(connected(app)).toEqual(new Set(["A"]));
  });

  test("evicts the least recently shown entry, counts the shown one in the capacity, remounts an evicted one", async () => {
    const app = await openKeepAlive();
    for (const name of ["B", "C", "D", "A", "E"]) await app.press(`label:Show ${name}`);
    expect(await instanceOn(app, "B")).toBe("B#6");
    expect(connected(app)).toEqual(new Set(["B"]));
    expect(await instanceOn(app, "E")).toBe("E#5");
    expect(await instanceOn(app, "A")).toBe("A#1");
    expect(await instanceOn(app, "C")).toBe("C#7");
  });

  test("with capacity 1 only the shown entry is kept", async () => {
    const app = await openKeepAlive({ capacity: "1" });
    await app.press("label:Show B");
    expect(await instanceOn(app, "A")).toBe("A#3");
  });

  test("a retention that drops hidden entries leaves nothing hidden behind", async () => {
    const app = await openKeepAlive({ retention: "drop" });
    await app.press("label:Show B");
    expect(await instanceOn(app, "A")).toBe("A#3");
  });

  test("an empty key hides the entries without replacing them", async () => {
    const app = await openKeepAlive();
    await app.press("label:Show none");
    expect(connected(app).size).toBe(0);
    expect(app.texts().some((text) => text.startsWith("A#"))).toBe(false);
    expect(await instanceOn(app, "A")).toBe("A#1");
  });

  test("onBeforeHide runs before the outgoing entry hides, and not for the same key", async () => {
    const app = await openKeepAlive();
    await app.press("label:Show A");
    await app.press("label:Show B");
    await app.press("label:Show none");
    expect(calls(app).filter((call) => call.startsWith("before-hide:"))).toEqual(["before-hide:B", "before-hide:null"]);
  });

  test("showing an entry again does not reorder the retained entries", async () => {
    const app = await openKeepAlive();
    await app.press("label:Show B");
    const before = [app.layout("id:entry-A")?.y, app.layout("id:entry-B")?.y];
    await app.press("label:Show A");
    await app.press("label:Show B");
    expect([app.layout("id:entry-A")?.y, app.layout("id:entry-B")?.y]).toEqual(before);
  });
});
