import { PROBE_KEY } from "../../harness/probe";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { checksStates, pillStates, referencePreviewStates } from "../../src/ui/reference-preview.states";
import reactDark from "../../units/reference-preview/react.dark.layout.json";
import reactLight from "../../units/reference-preview/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { heightAroundTexts } from "../helpers/wrapped-text";

const states = [...referencePreviewStates, ...checksStates, ...pillStates];
const target = (state: string, part?: string) => `id:reference-preview-${state}${part ? `-${part}` : ""}`;

/** Each of the long body's eight paragraphs fills one line in React and two in the test host, which has no fonts. */
const LONG_BODY_EXTRA_LINES = 8;

describe("ReferencePreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has a React node and matches its height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-preview", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          throw new Error(`Missing React layout for ${id}`);
        }
        // The test host wraps long texts into other lines than React, so the boxes are compared around them.
        const sends = `${id}-sends`;
        const sendsOfReact = react.nodes.find((node: { testID: string | null }) => node.testID === sends);
        expect({ sends, shown: app.count(`id:${sends}`) }).toEqual({ sends, shown: sendsOfReact ? 1 : 0 });
        const around = (height: number | undefined, text: number | undefined) => sendsOfReact ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
        const longBody = /-(pull|tracker)-long$/.test(id) ? LONG_BODY_EXTRA_LINES * 23 : 0;
        const height = around(app.layout(`id:${id}`)?.height, sendsOfReact && app.layout(`id:${sends}`)?.height);
        expectReactBox({ id, height: height === undefined ? undefined : height - longBody, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(expected.bounds.height, sendsOfReact?.bounds.height), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-preview");
    expectReactTexts(app, reactLight.nodes);
  });

  test("keeps metadata inside the pinned scroll region, between the header and footer", async () => {
    const app = await openUnit("reference-preview");
    for (const state of ["pull-pinned", "pull-loading", "pull-error", "tracker-pinned", "tracker-loading", "tracker-error"]) {
      const scroll = app.layout(target(state, "scroll"));
      const header = app.layout(target(state, "header"));
      const meta = app.layout(target(state, "meta"));
      const footer = app.layout(target(state, "footer"));
      if (!scroll || !header || !meta || !footer) throw new Error(`Missing pinned section in ${state}`);
      expect(header.y + header.height).toBeLessThanOrEqual(scroll.y);
      expect(meta.y).toBeGreaterThanOrEqual(scroll.y);
      expect(footer.y).toBeGreaterThanOrEqual(scroll.y + scroll.height);
    }
    for (const state of ["pull", "tracker"]) {
      expect(app.count(target(state, "scroll"))).toBe(0);
      expect(app.count(`${target(state, "body")} >> text:No description.`)).toBe(1);
    }
    expect(app.count(`${target("pull-error")} >> text:Couldn’t load the list: Host unavailable`)).toBeGreaterThan(0);
    expect(app.count(`${target("tracker-error")} >> text:Couldn’t load the list: Host unavailable`)).toBeGreaterThan(0);
    expect(app.count(`${target("pull-long")} >> role:button[Expand]`)).toBe(0);
  });

  test("toggles the pinned diff option and opens checks exactly once", async () => {
    const app = await openUnit("reference-preview");
    const checkbox = target("pull-pinned", "include-diff");
    expect(app.accessibility(checkbox)).toMatchObject({ role: "checkbox", name: "Also send the diff", checked: "true" });
    await app.press(checkbox);
    expect(app.accessibility(checkbox)?.checked).toBe("false");
    await app.waitUntil(() => probeCount(app, "reference-preview-pull-pinned:diff:false") === 1);
    const checks = target("pull", "checks");
    expect(app.accessibility(checks)).toMatchObject({ role: "button" });
    await app.press(checks);
    await app.waitUntil(() => probeCount(app, "reference-preview-pull:checks") === 1);
  });

  test("shows revision controls only for revision hosts with multiple revisions", async () => {
    const app = await openUnit("reference-preview");
    expect(app.count(target("pull-revisions-unsupported", "revision"))).toBe(0);
    expect(app.count(target("change-single-revision", "revision"))).toBe(0);
    const picker = target("change-revisions", "revision");
    expect(app.accessibility(picker)).toMatchObject({ role: "button", name: "Patchset" });
    expect(app.count(`${picker} >> text:Patchset 2, latest`)).toBe(1);
    await app.press(picker);
    await app.press("role:menuitemradio[Patchset 1]");
    await app.waitUntil(() => probeCount(app, "reference-preview-change-revisions:revision:a") === 1);
    expect(app.count(`${picker} >> text:Patchset 1`)).toBe(1);
    expect(app.count(`${target("change-revisions", "flags")} >> text:Private`)).toBe(1);
    expect(app.count(`${target("change-revisions", "flags")} >> text:Topic: login`)).toBe(1);
    expect(app.count(`${target("change-revisions", "meta")} >> text:refs/changes/21/4321/2`)).toBe(0);
  });

  test("uses the field values from the current tracker read", async () => {
    const app = await openUnit("reference-preview");
    for (const state of ["tracker-fields-loading", "tracker-fields-same", "tracker-fields-older"]) {
      expect(app.count(`${target(state, "meta")} >> text:5`)).toBe(1);
      expect(app.count(`${target(state, "meta")} >> text:2026-04-05`)).toBe(1);
    }
    expect(app.count(`${target("tracker-fields-newer", "meta")} >> text:8`)).toBe(1);
    expect(app.count(`${target("tracker-fields-newer", "meta")} >> text:Due date`)).toBe(0);
    expect(app.count(`${target("tracker-fields-removed", "meta")} >> text:Story points`)).toBe(0);
  });

  test("offers reply only when supported by the repository read or tracker capabilities", async () => {
    const app = await openUnit("reference-preview");
    for (const state of ["discussion", "discussion-error", "tracker", "tracker-unsupported"]) {
      expect(app.accessibility(target(state, "reply"))).toMatchObject({ role: "button", name: "Reply" });
    }
    for (const state of ["discussion-loading", "discussion-denied"]) {
      expect(app.count(target(state, "reply"))).toBe(0);
    }
  });

  test("gates editing on permission and the complete description", async () => {
    const app = await openUnit("reference-preview");
    for (const state of ["pull", "edit-linked", "edit-loading", "edit-denied", "edit-truncated"]) {
      expect(app.count(target(state, "edit"))).toBe(0);
    }
    for (const state of ["edit-error", "edit-truncated-ready", "edit"]) {
      expect(app.accessibility(target(state, "edit"))?.role).toBe("button");
    }
  });

  test("starts on the title, cancels with Escape and saves the trimmed title on Enter", async () => {
    const app = await openUnit("reference-preview");
    const edit = target("edit", "edit");
    const title = target("edit", "title-input");
    const save = target("edit", "save");
    await app.press(edit);
    expect(app.value(title)).toBe("Preview layout");
    expect(app.accessibility(save)).toMatchObject({ role: "button", disabled: true });
    await app.keyboard.press("escape");
    expect(app.count(title)).toBe(0);
    await app.keyboard.press("enter");
    expect(app.value(title)).toBe("Preview layout");
    await app.clear(title);
    await app.type(title, "  Renamed  ");
    await app.keyboard.press("enter");
    const call = "reference-preview-edit:save:Renamed:Complete description from the host.";
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.count(title)).toBe(0);
  });

  test("Enter and Escape belong to the input method while the title composes", async () => {
    const app = await openUnit("reference-preview", { platform: "linux" });
    const title = target("edit", "title-input");
    await app.press(target("edit", "edit"));
    await app.clear(title);
    await app.type(title, "Name");
    await app.compose(title, "に");
    await app.keyboard.press("enter");
    await app.keyboard.press("escape");
    expect(app.count(title)).toBe(1);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain("reference-preview-edit:save");
    await app.compose(title, "");
    await app.keyboard.press("escape");
    expect(app.count(title)).toBe(0);
  });

  test("the description takes Escape and Ctrl+Enter, but not while a word is composed", async () => {
    const app = await openUnit("reference-preview", { platform: "linux" });
    const body = target("edit", "body-editor");
    const saves = () => app.storage()[PROBE_KEY] ?? "";
    await app.press(target("edit", "edit"));
    await app.type(body, " more");
    await app.compose(body, "に");
    await app.keyboard.press("escape");
    await app.keyboard.press("ctrl+enter");
    expect(app.count(body)).toBe(1);
    expect(saves()).not.toContain("reference-preview-edit:save");
    await app.compose(body, "");
    await app.keyboard.press("escape");
    expect(app.count(body)).toBe(0);
    await app.press(target("edit", "edit"));
    await app.type(body, " more");
    await app.keyboard.press("ctrl+enter");
    await app.waitUntil(() => saves().includes("reference-preview-edit:save:Preview layout:"));
    expect(app.count(body)).toBe(0);
  });

  test("keeps the attempted title on rejection and blocks repeat saves while pending", async () => {
    const app = await openUnit("reference-preview");
    for (const state of ["edit-rejected", "edit-saving"]) {
      const title = target(state, "title-input");
      const save = target(state, "save");
      await app.press(target(state, "edit"));
      await app.clear(title);
      await app.type(title, "Draft title");
      await app.press(save);
      const call = `reference-preview-${state}:save:Draft title:Complete description from the host.`;
      await app.waitUntil(() => probeCount(app, call) === 1);
      expect(app.value(title)).toBe("Draft title");
      if (state === "edit-saving") {
        expect(app.accessibility(save)?.disabled).toBe(true);
        expect(app.accessibility(target(state, "cancel"))?.disabled).toBe(true);
        await pressDisabled(app, save);
        expect(probeCount(app, call)).toBe(1);
      }
    }
  });

  test("the refresh and edit buttons show their hints while the card is read again", async () => {
    const app = await openUnit("reference-preview", {}, { rereads: "true" });
    await app.hover(target("issue-worktree", "refresh"));
    await app.waitFor(target("issue-worktree", "refresh-tooltip"), { timeout: 2000 });
    await app.hover(target("edit", "edit"));
    await app.waitFor("text:Edit title and description", { timeout: 2000 });
  });
});
