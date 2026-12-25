import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { childDirectory, rowDirectory, rowID, sessionNodeItemStates } from "../../src/ui/session-node-item.states";
import { t } from "../../src/lib/i18n";
import { TOOLTIP_DELAY } from "../../src/ui/tooltip";
import reactDark from "../../units/session-node-item/react.dark.layout.json";
import reactLight from "../../units/session-node-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sessionNodeItemStates];

describe("SessionNodeItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-node-item", { colorScheme: scheme });
      for (const state of states) {
        const id = rowID(state);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-node-item");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("hover and keyboard focus fade the row's facts where its actions show, so they never overlap", async () => {
    // The failed row has a mark at its end. The plain row has no facts, in React either, so its empty box is not in the tree.
    const row = "session-node-item-failed";
    const hovered = await openUnit("session-node-item");
    expect(hovered.viewStyle(`id:${row}-body-meta`)?.effectiveOpacity).toBe(1);
    await hovered.hover(`id:${row}-main`);
    await hovered.waitUntil(() => hovered.viewStyle(`id:${row}-actions`)?.effectiveOpacity === 1);
    expect(hovered.viewStyle(`id:${row}-body-meta`)?.effectiveOpacity).toBe(0);
    const focused = await openUnit("session-node-item");
    for (let step = 0; step < 40 && focused.viewStyle(`id:${row}-actions`)?.effectiveOpacity !== 1; step++) await focused.keyboard.press("tab");
    expect(focused.viewStyle(`id:${row}-actions`)?.effectiveOpacity).toBe(1);
    expect(focused.viewStyle(`id:${row}-body-meta`)?.effectiveOpacity).toBe(0);
  });

  test("the hover preview displays the session's compact activity age", async () => {
    const app = await openUnit("session-node-item", { width: 900 }, { recent: "true" });
    await app.hover("id:session-node-item-plain-main");
    await app.waitFor("text:14m");
  });

  for (const [mark, row, title] of [
    ["the activity mark", "failed", "Failed session"],
    ["a permission badge", "waiting", "Waiting parent"],
  ] as const) {
    test(`${mark} shows its own hint without the row's preview, and the title still opens the preview`, async () => {
      const app = await openUnit("session-node-item", { width: 900 }, { recent: "true" });
      const target = row === "failed" ? `label:${t("sessions.sidebar.session.status.failed")}` : `role:button[${t("sessions.sidebar.session.status.permissionRequiredOpen")}]`;
      const hint = `text:${t(row === "failed" ? "sessions.sidebar.session.status.failed" : "sessions.sidebar.session.status.permissionRequiredOpen")}`;
      const previews = () => app.texts().filter((text) => text === title).length - 1;
      await app.hover(target);
      await app.waitFor(hint);
      await app.wait(TOOLTIP_DELAY * 2);
      expect(previews()).toBe(0);
      await app.hover(`id:session-node-item-${row}-main`);
      await app.wait(TOOLTIP_DELAY * 2);
      expect(previews()).toBe(1);
      await app.hover(target);
      await app.wait(TOOLTIP_DELAY * 2);
      expect(previews()).toBe(0);
      await app.hover("id:row-preview-panel");
      await app.wait(TOOLTIP_DELAY * 2);
      expect(previews()).toBe(0);
      await app.hover("id:session-node-item-plain-main");
      await app.wait(TOOLTIP_DELAY * 2);
      await app.hover(target);
      expect(previews()).toBe(0);
      await app.waitFor(hint);
      expect(previews()).toBe(0);
    });
  }

  test("jumping from a session row to the panel clears its preview and pending hover", async () => {
    const app = await openUnit("session-node-item", { width: 900 }, { recent: "true" });
    const row = "id:session-node-item-plain-main";
    const panel = "id:row-preview-panel";

    await app.hover(row);
    await app.waitFor("text:14m");
    await app.hover(panel);
    await app.waitFor("text:14m", { state: "gone" });

    // Wait out the native tooltip grace period before testing a pending open.
    await app.wait(TOOLTIP_DELAY);
    await app.hover(row);
    expect(app.shows("text:14m")).toBe(false);
    await app.hover(panel);
    await app.wait(TOOLTIP_DELAY);
    expect(app.shows("text:14m")).toBe(false);

    await app.hover(row);
    await app.waitFor("text:14m");
  });

  test("the pointer reaches the issues in a chat's preview, and leaving them closes it", async () => {
    const app = await openUnit("session-node-item", { width: 900 }, { recent: "true", refs: "true" });
    const issue = "text:Linked issue 42";
    await app.hover("id:session-node-item-plain-main");
    await app.waitFor(issue);
    await app.hover(issue);
    await app.wait(500);
    expect(app.shows(issue)).toBe(true);
    await app.hover("id:row-preview-panel");
    await app.waitFor(issue, { state: "gone" });
  });

  test("the hint of the issue badge replaces the chat's preview, which returns with the pointer", async () => {
    const app = await openUnit("session-node-item", { width: 900 }, { refs: "true" });
    const row = "session-node-item-machine-detailed";
    const list = `id:${row}-refs-tooltip`;
    const previewOnly = "text:runner-branch";
    await app.hover(`id:${row}-main`);
    await app.waitUntil(() => app.count("text:Linked issue 42") === 1);
    const branches = app.count(previewOnly);
    await app.hover(`id:${row}-refs`);
    await app.waitFor(list);
    await app.waitUntil(() => app.count("text:Linked issue 42") === 1 && app.count(previewOnly) === branches - 1);
    await app.hover(`text:Detailed machine parent`);
    await app.waitFor(list, { state: "gone" });
    await app.waitUntil(() => app.count(previewOnly) === branches);
  });

  test("opening Settings dismisses an already visible preview without moving the pointer", async () => {
    const app = await openUnit("session-node-item", { width: 900 }, { recent: "true" });
    await app.hover("id:session-node-item-plain-main");
    await app.waitFor("text:14m");
    await app.keyboard.press("mod+,");
    await app.waitFor("id:row-settings-dialog");
    await app.waitUntil(() => !app.shows("text:14m"));
  });
  test("only parents expose expanders; expanding uses the row's exact context key", async () => {
    const app = await openUnit("session-node-item");
    expect(app.count("id:session-node-item-plain-expand")).toBe(0);
    expect(app.accessibility("id:session-node-item-parent-expand")?.expanded).toBe(false);
    expect(app.accessibility("id:session-node-item-detailed-expand")?.expanded).toBe(true);
    await app.press("id:session-node-item-parent-expand");
    expect(probeCount(app, "expand:project:active:parent")).toBe(1);
    expect(app.count("id:session-node-item-parent-child")).toBe(1);
    await app.press("id:session-node-item-parent-expand");
    expect(app.count("id:session-node-item-parent-child")).toBe(0);
    expect(probeCount(app, `select:parent:${rowDirectory}`)).toBe(0);
  });

  test("the row opens itself, but the pending badge opens the child in its worktree", async () => {
    const app = await openUnit("session-node-item");
    expect(app.accessibility("id:session-node-item-plain-main")).toMatchObject({ name: "Ship the release", role: "button" });
    await app.press("id:session-node-item-plain-main");
    expect(probeCount(app, `select:plain:${rowDirectory}`)).toBe(1);
    await app.press("role:button[Permission required. Opens the session that asks]");
    expect(probeCount(app, `select:waiting-child:${childDirectory}`)).toBe(1);
    expect(probeCount(app, `select:waiting:${rowDirectory}`)).toBe(0);
  });

  test("the machine parent keeps both its expander and its named machine mark", async () => {
    const app = await openUnit("session-node-item");
    expect(app.count("id:session-node-item-machine-expand")).toBe(1);
    expect(app.texts()).toContain("runner-branch");
    expect(app.count("role:image[Machine: Fixture runner]")).toBeGreaterThan(0);
    expect(app.count("id:session-node-item-machine-detailed-expand")).toBe(1);
  });

  test("a detailed row names its project only while there is more than one, as in React", async () => {
    const alone = await openUnit("session-node-item");
    expect(alone.texts()).not.toContain("Fixture");
    const two = await openUnit("session-node-item", {}, { projects: "2" });
    expect(two.texts().filter((text) => text === "Fixture")).toHaveLength(1);
  });

  test("the row around a chat's title is not a button of its own", async () => {
    const app = await openUnit("session-node-item");
    expect(app.accessibility("id:session-node-item-plain-main")?.role).toBe("button");
    expect(app.accessibility("id:session-node-item-plain")?.role).not.toBe("button");
  });
});
