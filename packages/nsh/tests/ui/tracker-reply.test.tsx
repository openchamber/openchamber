import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { trackerReplyItem, trackerReplyRows } from "../../src/ui/tracker-reply.states";
import interactions from "../../units/tracker-reply/interactions.json";
import reactDark from "../../units/tracker-reply/react.dark.layout.json";
import reactLight from "../../units/tracker-reply/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "tracker-reply";
const empty = `${unit}-empty`;
const ready = `${unit}-ready`;
const error = `${unit}-error`;
const field = (id: string) => `id:${id}-textarea-field`;
const button = (id: string) => `id:${id}-submit`;

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Missing interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
    if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key);
    if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("TrackerReply", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React state heights, fills and opacity (${scheme})`, async () => {
      expectReferenceBoxes(await openUnit(unit, { colorScheme: scheme }), reference);
    });
  }

  test("shows React's labels and every fixture's draft", async () => {
    const app = await openUnit(unit);
    const nodes: { testID: string; text: string | null }[] = reactLight.nodes;
    for (const node of nodes) {
      if (!node.text) continue;
      if (node.testID.endsWith("-textarea-field")) expect(app.value(`id:${node.testID}`)).toBe(node.text);
      else expect(app.texts()).toContain(node.text);
    }
    for (const { id, draft } of trackerReplyRows.flat()) {
      expect(app.value(field(id))).toBe(draft);
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "region", name: "Comment" });
      expect(app.accessibility(field(id))?.name).toBe("Comment");
      expect(app.accessibility(button(id))).toMatchObject({ role: "button", name: "Comment", disabled: !draft.trim() });
      expect(app.accessibility(`id:${id}-textarea-resize`)).toMatchObject({ role: "adjustable", name: "Resize textarea" });
    }
  });

  test("empty and whitespace-only drafts cannot post", async () => {
    const app = await openUnit(unit);
    for (const id of [empty, `${unit}-whitespace`]) {
      await expect(app.press(button(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${id}:post`)).toBe(0);
    }
  });

  test("hover reveals the posting shortcut", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "hover");
    expect(app.texts()).toContain("⌘ + Enter");
    await app.hover(field(ready));
    await app.waitUntil(() => !app.shows(`id:${ready}-tooltip`));
    expect(probeCount(app, `${ready}:post`)).toBe(0);
  });

  for (const [interaction, body] of [
    ["posted", "  Fixed in the next build.  "],
    ["keyboard-posted", "First line\nSecond line"],
  ]) {
    test(`${interaction} sends the original body once, clears it and refreshes`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      expect(probeCount(app, JSON.stringify({
        provider: "linear", input: { identifier: trackerReplyItem(empty).identifier, body, account: null },
      }))).toBe(1);
      expect(probeCount(app, `${empty}:post`)).toBe(1);
      expect(probeCount(app, `${empty}:refresh`)).toBe(1);
      expect(app.value(field(empty))).toBe("");
      expect(app.enabled(button(empty))).toBe(false);
      expect(app.texts()).toContain("Commented on ENG-EMPTY");
    });
  }

  test("posting disables editing and ignores further presses", async () => {
    const app = await openUnit(unit);
    await play(app, "posting");
    expect(app.enabled(field(ready))).toBe(false);
    await expect(app.press(button(ready))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${ready}:post`)).toBe(1);
    expect(probeCount(app, `${ready}:refresh`)).toBe(0);
  });

  for (const behavior of ["exception", "disconnected", "no-comment"]) {
    test(`${behavior} keeps the draft and allows retry without refreshing on failure`, async () => {
      const app = await openUnit(unit, {}, { behavior });
      await play(app, "refused");
      expect(app.value(field(error))).toBe("Trying again.");
      expect(app.texts()).toContain("Could not comment on ENG-ERROR");
      if (behavior === "exception") expect(app.texts()).toContain("Tracker unavailable");
      expect(probeCount(app, `${error}:post`)).toBe(1);
      expect(probeCount(app, `${error}:refresh`)).toBe(0);
      await app.press(button(error));
      await app.waitUntil(() => app.value(field(error)) === "");
      expect(probeCount(app, `${error}:post`)).toBe(2);
      expect(probeCount(app, `${error}:refresh`)).toBe(1);
    });
  }

  test("closing and switching accounts or tracker instances restore only the matching draft", async () => {
    const app = await openUnit(unit, {}, { behavior: "extended" });
    await app.type(field(ready), " For account A.");
    await app.press("id:tracker-reply-toggle");
    expect(app.shows(field(ready))).toBe(false);
    await app.press("id:tracker-reply-toggle");
    expect(app.value(field(ready))).toBe("Fixed in the next build. For account A.");
    await app.press("id:tracker-reply-switch");
    expect(app.value(field(ready))).toBe("");
    await app.type(field(ready), "For account B.");
    await app.press("id:tracker-reply-switch");
    expect(app.value(field(ready))).toBe("Fixed in the next build. For account A.");
    await app.press("id:tracker-reply-switch");
    expect(app.value(field(ready))).toBe("For account B.");
    await app.press("id:tracker-reply-switch-instance");
    expect(app.value(field(ready))).toBe("");
    await app.press("id:tracker-reply-switch-instance");
    expect(app.value(field(ready))).toBe("For account B.");
  });

  test("sends as the draft's account and leaves a newer draft intact after remounting", async () => {
    const app = await openUnit(unit, {}, { behavior: "extended" });
    await app.type(field(ready), " Sent as A.");
    await app.keyboard.press("cmd+enter");
    await app.waitFor(`id:${ready}-posting`);
    expect(probeCount(app, JSON.stringify({
      provider: "linear",
      input: {
        identifier: trackerReplyItem(ready).identifier, body: "Fixed in the next build. Sent as A.", account: "a", instance: "work",
      },
    }))).toBe(1);
    await app.press("id:tracker-reply-toggle");
    await app.press("id:tracker-reply-toggle");
    await app.clear(field(ready));
    await app.type(field(ready), "Written while sending.");
    await app.press("id:tracker-reply-finish");
    await app.waitUntil(() => probeCount(app, `${ready}:refresh`) === 1);
    expect(app.value(field(ready))).toBe("Written while sending.");
    await app.press("id:tracker-reply-toggle");
    await app.press("id:tracker-reply-toggle");
    expect(app.value(field(ready))).toBe("Written while sending.");
  });
});
