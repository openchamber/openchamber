import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { disconnectedMessage, issue, issueLink, siteA, siteB, wrongSiteTitle } from "../../src/ui/source-board-view.states";
import reactDark from "../../units/source-board-view/react.dark.layout.json";
import reactLight from "../../units/source-board-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (state: string) => `source-board-view-${state}`;
const part = (state: string, name: string) => `id:${id(state)}-${name}`;
const open = (state: string) => openUnit("source-board-view", {}, { state: id(state) });

describe("SourceBoardView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty desktop board matches the React surface in ${scheme}`, async () => {
      const app = await openUnit("source-board-view", { colorScheme: scheme });
      const target = id("base");
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
      expect(expected).toBeDefined();
      if (!expected) return;
      const actual = app.layout(`id:${target}`);
      expect(actual).toBeDefined();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expect(actual?.width).toBe(expected.bounds.width);
      expectReactBox({ id: target, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
        id: target, fill: expected.background,
      });
      expect(app.texts()).toContain(t("sourceBoard.empty.noProjects"));
    });
  }

  test("discovery shows pending and failure separately from the no-source state", async () => {
    const pending = await open("loading");
    expect(pending.texts()).toContain(t("gitView.empty.discoveringRepositories"));
    expect(pending.count(part("loading", "retry"))).toBe(0);
    const failed = await open("error");
    expect(failed.texts()).toContain(t("gitView.empty.discoverFailed"));
    expect(failed.accessibility(part("error", "retry"))?.name).toBe(t("gitView.empty.retryDiscovery"));
    await failed.press(part("error", "retry"));
    expect(probeCount(failed, "retry-discovery")).toBe(1);
    const empty = await open("no-source");
    expect(empty.texts()).toContain(t("sourceBoard.empty.noSource"));
    await empty.press(part("no-source", "settings"));
    expect(probeCount(empty, "open-settings")).toBe(1);
  });

  test("narrow list opens from the item button and closes with Escape from search", async () => {
    const app = await open("narrow");
    const toggle = part("narrow", "toggle");
    const dropdown = part("narrow", "dropdown");
    expect(app.accessibility(toggle)?.name).toBe(t("sourceBoard.list.toggleAria", { item: issue }));
    expect(app.count(dropdown)).toBe(0);
    await app.press(toggle);
    expect(app.shows(dropdown)).toBe(true);
    await app.type(part("narrow", "search-input"), "7");
    await app.keyboard.press("escape");
    expect(app.count(dropdown)).toBe(0);
  });

  test("the refresh button sends one refresh to the current list", async () => {
    const app = await open("split");
    const refresh = part("split", "refresh");
    expect(app.accessibility(refresh)?.name).toBe(t("sourceBoard.list.refresh"));
    await app.press(refresh);
    expect(probeCount(app, "refresh-list")).toBe(1);
  });

  test("dragging the resize handle changes the measured split in both directions", async () => {
    for (const [state, delta] of [["split", 10], ["rtl", -10]] as const) {
      const app = await open(state);
      const resize = part(state, "resize");
      const list = part(state, "list");
      const name = state === "rtl" ? "تغيير حجم القائمة" : t("sourceBoard.list.resize");
      await app.waitUntil(() => app.accessibility(resize)?.name === name);
      const before = app.layout(list)?.width;
      expect(before).toBeDefined();
      if (before === undefined) return;
      await app.drag(resize, { x: 10 });
      expect(Math.round(app.layout(list)?.width ?? 0)).toBe(Math.round(before + delta));
      expect(probeCount(app, `width:${Math.round(before + delta)}`)).toBeGreaterThan(0);
    }
  });

  test("mobile closes through the visible Close button", async () => {
    const app = await open("mobile-empty");
    const close = part("mobile-empty", "close");
    expect(app.accessibility(close)?.name).toBe(t("mobile.surface.closeAria"));
    await app.press(close);
    expect(probeCount(app, "close")).toBe(1);
  });

  test("mobile opens a tapped issue without focusing search and Back returns to the list", async () => {
    const app = await open("mobile");
    const row = `id:${id("mobile")} >> role:option`;
    const back = part("mobile", "back");
    const close = part("mobile", "close");
    await app.press(row);
    await app.waitFor(back);
    expect(app.shows(part("mobile", "preview"))).toBe(true);
    expect(probeCount(app, "focus-search")).toBe(0);
    await app.press(back);
    await app.waitFor(row);
    expect(app.shows(close)).toBe(true);
    expect(probeCount(app, "close")).toBe(0);
  });

  test("a Jira link on a disconnected site never falls back to the same issue key on the active site", async () => {
    const app = await open("cross-site");
    expect(probeCount(app, `get:${siteB}:${issue}`)).toBe(1);
    expect(probeCount(app, `get:${siteA}:${issue}`)).toBe(0);
    await app.waitUntil(() => probeCount(app, `list:${issueLink}`) === 1);
    expect(probeCount(app, `list:${issue}`)).toBe(0);
    expect(probeCount(app, "opened-preview")).toBe(0);
    expect(app.texts().some((text) => text.endsWith(disconnectedMessage))).toBe(true);
    expect(app.texts()).not.toContain(wrongSiteTitle);
  });
});
