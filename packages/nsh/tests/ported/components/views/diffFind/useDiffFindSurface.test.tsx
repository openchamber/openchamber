import { expect, open, test } from "nsh/test";

import { probeCount } from "../../../../helpers/open-unit";

async function fixture(params: Record<string, string> = {}) {
  const app = await open("./diff-find-surface-app.tsx", { platform: "macos", clock: {}, host: { params } });
  return { app, send: (command: string) => app.host.send("diff-find", command) };
}

test("only visible surfaces with eligible focus claim Find and select the query", async () => {
  const hidden = await fixture({ hidden: "true" });
  await hidden.send("find");
  expect(probeCount(hidden.app, "find:false")).toBe(1);
  expect(hidden.app.texts()).toContain("false:pr:1:false:0");

  const { app, send } = await fixture();
  await send("foreign-editor");
  await send("foreign-surface");
  expect(probeCount(app, "find:false")).toBe(2);
  expect(app.texts()).toContain("true:pr:1:false:0");
  await send("find");
  await app.waitUntil(() => app.texts().includes("true:pr:1:true:1"));
  expect(probeCount(app, "find:true")).toBe(1);
});

test("Escape keeps the editor and IME in control, then closes from the surface", async () => {
  const { app, send } = await fixture();
  await send("find");
  await app.waitUntil(() => app.texts().includes("true:pr:1:true:1"));
  await send("escape-editor");
  await send("escape-composing");
  expect(probeCount(app, "escape:false")).toBe(2);
  expect(app.texts()).toContain("true:pr:1:true:1");
  await send("escape");
  await app.waitUntil(() => app.texts().includes("true:pr:1:false:1"));
});

test("reveals, paints, and centers only the active file, and switches on Next", async () => {
  const { app, send } = await fixture();
  await send("a.ts");
  await send("b.ts");
  await send("query");
  await app.clock?.runFor(50);
  expect(probeCount(app, "reveal:a.ts:true")).toBe(1);
  expect(probeCount(app, "paint:a.ts:1:0")).toBe(1);
  expect(probeCount(app, "paint:b.ts:1:0")).toBe(0);
  expect(probeCount(app, "scroll:a.ts:1:additions:center")).toBe(1);

  await send("next");
  await app.clock?.runFor(50);
  expect(probeCount(app, "reveal:b.ts:true")).toBe(1);
  expect(probeCount(app, "paint:a.ts::0")).toBeGreaterThan(1);
  expect(probeCount(app, "paint:b.ts:1:0")).toBe(1);
  expect(probeCount(app, "scroll:b.ts:1:additions:center")).toBe(1);
});

test("a viewer mounted after the layout retry budget receives the outstanding match", async () => {
  const { app, send } = await fixture();
  await send("query");
  await app.clock?.runFor(6000);
  expect(probeCount(app, "reveal:a.ts:false")).toBe(1);
  await send("a.ts");
  await app.clock?.runFor(50);
  expect(probeCount(app, "paint:a.ts:1:0")).toBe(1);
  expect(probeCount(app, "scroll:a.ts:1:additions:center")).toBe(1);
});

test("closing Find, hiding the pane, or changing comparison discards a match waiting for its viewer", async () => {
  for (const change of ["escape", "hide", "switch"]) {
    const { app, send } = await fixture();
    await send("query");
    await app.waitUntil(() => probeCount(app, "reveal:a.ts:false") === 1);
    await send(change);
    if (change === "hide") {
      await app.waitUntil(() => app.texts().includes("false:pr:1:true:0"));
      await send("show");
    }
    await send("a.ts");
    await app.clock?.runFor(50);
    expect(probeCount(app, "scroll:a.ts:1:additions:center")).toBe(0);
  }
});

test("a word request preserves the file, line, side, and offset and focuses Find", async () => {
  const { app, send } = await fixture();
  await send("word");
  await app.waitUntil(() => app.texts().includes("true:pr:1:true:1"));
  expect(probeCount(app, "word:needle:b.ts:deletions:8:2")).toBe(1);
});

test("direct jumps keep waiting after the find deadline and use the dedicated reveal when provided", async () => {
  for (const dedicated of [false, true]) {
    const { app, send } = await fixture({ dedicated: String(dedicated) });
    await send("location");
    expect(probeCount(app, "location:b.ts")).toBe(dedicated ? 1 : 0);
    expect(probeCount(app, "reveal:b.ts:false")).toBe(dedicated ? 0 : 1);
    await app.clock?.runFor(6000);
    await send("b.ts");
    await app.clock?.runFor(50);
    expect(probeCount(app, "scroll:b.ts:42:additions:center")).toBe(1);
  }
});

test("switching comparisons or hiding and restoring a pane discards its queued direct jump", async () => {
  for (const change of ["switch", "hide"]) {
    const { app, send } = await fixture();
    await send("location");
    await send(change);
    await app.waitUntil(() => app.texts().includes(change === "switch" ? "true:pr:2:false:0" : "false:pr:1:false:0"));
    if (change === "hide") await send("show");
    await send("b.ts");
    await app.clock?.runFor(50);
    expect(probeCount(app, "scroll:b.ts:42:additions:center")).toBe(0);
  }
});
