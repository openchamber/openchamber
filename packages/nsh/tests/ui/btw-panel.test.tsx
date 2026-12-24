import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/btw-panel/react.dark.layout.json";
import reactLight from "../../units/btw-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the pending panel matches React in ${scheme}`, async () => {
    const app = await openUnit("btw-panel", { colorScheme: scheme });
    for (const id of ["btw", "btw-cancel"]) {
      const react = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
      const native = app.layout(`id:${id}`);
      if (!react || !native) throw new Error(`Expected ${id} in both fixtures`);
      expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react.background });
    }
    expect(app.texts()).toContain("Ask your question");
  });
}

test("pending Cancel and Escape dismiss the question once", async () => {
  const click = await openUnit("btw-panel");
  expect(click.accessibility("id:btw")).toMatchObject({ role: "dialog", name: "btw" });
  expect(click.accessibility("id:btw-cancel")).toMatchObject({ role: "button", name: "Cancel this BTW question", disabled: false });
  await click.press("id:btw-cancel");
  expect(probeCount(click, "exit")).toBe(1);
  expect(click.shows("id:btw")).toBe(false);

  const keyboard = await openUnit("btw-panel");
  await keyboard.keyboard.press("tab");
  await keyboard.keyboard.press("enter");
  expect(probeCount(keyboard, "exit")).toBe(1);
  expect(keyboard.shows("id:btw")).toBe(false);

  const escape = await openUnit("btw-panel");
  await escape.keyboard.press("escape");
  expect(probeCount(escape, "exit")).toBe(1);
  expect(escape.shows("id:btw")).toBe(false);
});

test("the toggle expands and collapses the parent panel, and collapsed Escape is ignored", async () => {
  const app = await openUnit("btw-panel-collapsed-idle");
  const toggle = "id:btw-toggle";
  expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Expand the btw panel", disabled: false });
  expect(app.layout(toggle)).toMatchObject({ width: 38, height: 16 });
  await app.keyboard.press("escape");
  expect(probeCount(app, "exit")).toBe(0);
  await app.press(toggle);
  expect(probeCount(app, "collapse:ses_parent:false")).toBe(1);
  expect(app.accessibility(toggle)?.name).toBe("Collapse the btw panel");
  expect(app.shows("id:btw-loading")).toBe(true);
  await app.press(toggle);
  expect(probeCount(app, "collapse:ses_parent:true")).toBe(1);
  expect(app.shows("id:btw-loading")).toBe(false);
});

test("promote and destroy target the fork in its own directory", async () => {
  const app = await openUnit("btw-panel-collapsed-idle");
  expect(app.accessibility("id:btw-promote")).toMatchObject({ role: "button", name: "Keep as a separate session", disabled: false });
  expect(app.accessibility("id:btw-destroy")).toMatchObject({ role: "button", name: "Destroy this btw session", disabled: false });
  await app.press("id:btw-promote");
  expect(probeCount(app, "promote:ses_parent:ses_fork:/repo/fork")).toBe(1);
  await app.press("id:btw-destroy");
  expect(probeCount(app, "destroy:ses_parent:ses_fork:/repo/fork")).toBe(1);
  expect(app.shows("id:btw")).toBe(false);
});

test("loading, working and absent panels keep distinct content", async () => {
  for (const id of ["creating", "expanded-empty"]) {
    const app = await openUnit(`btw-panel-${id}`);
    expect(app.texts()).toContain("Starting btw session…");
    expect(app.shows("id:btw-body")).toBe(false);
  }
  for (const id of ["no-stage", "hidden"]) {
    const app = await openUnit(`btw-panel-${id}`);
    expect(app.shows("id:btw")).toBe(false);
  }
  const busy = await openUnit("btw-panel-working");
  expect(busy.shows("id:btw-body")).toBe(true);
  expect(busy.texts()).toContain("Working…");
});

test("the transcript keeps comment-only and late quote rows and omits inherited history and notices", async () => {
  const quote = await openUnit("btw-panel-quote");
  expect(quote.texts()).toContain("Quoted from an earlier message");
  expect(quote.texts()).toContain("Why is that?");
  await quote.press("text:Why is that?");
  expect(quote.texts()).toContain("Earlier answer");
  const boundary = await openUnit("btw-panel-boundary");
  expect(boundary.texts()).toContain("Why is that?");
  expect(boundary.texts()).not.toContain("Old comment");
  const notice = await openUnit("btw-panel-notice");
  expect(notice.texts()).toContain("Because of the cache.");
  expect(notice.texts()).not.toContain("OpenCode restarted");
  expect(notice.texts()).not.toContain("Plugin notice");
});

test("the shared transcript starts with completed Activity folded", async () => {
  const app = await openUnit("btw-panel-activity");
  expect(app.texts()).toContain("The repo is clean.");
  expect(app.texts()).not.toContain("git status");
  await app.press("text:Activity");
  expect(app.texts()).toContain("git status");
  await app.press("text:Activity");
  expect(app.texts()).not.toContain("git status");
});

test("a form ID shared by two forks retains only the draft for its own parent", async () => {
  for (const variant of ["form", "form-same-directory"]) {
    const app = await openUnit(`btw-panel-${variant}`);
    const note = "id:btw-form-note";
    expect(app.value(note)).toBe("");
    await app.type(note, "typed in the first fork");
    await app.press("id:other-parent");
    expect(app.value(note)).toBe("");
    await app.press("id:first-parent");
    expect(app.value(note)).toBe("typed in the first fork");
    await app.press("id:other-parent");
    expect(app.value(note)).toBe("");
  }
});

test("settling a form clears its draft before the ID is reused, even in another parent", async () => {
  for (const otherParent of [false, true]) {
    const app = await openUnit("btw-panel-form");
    const note = "id:btw-form-note";
    await app.type(note, "answer for the old question");
    if (otherParent) await app.press("id:other-parent");
    await app.press("id:settle-first");
    if (!otherParent) expect(app.value(note)).toBeNull();
    await app.press("id:reopen-first");
    if (otherParent) await app.press("id:first-parent");
    expect(app.texts()).toContain("A different question");
    expect(app.value(note)).toBe("");
  }
});
