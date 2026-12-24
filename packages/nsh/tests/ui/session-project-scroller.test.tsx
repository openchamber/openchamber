import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { topMatchTitle } from "../../src/ui/session-project-scroller.states";
import reactDark from "../../units/session-project-scroller/react.dark.layout.json";
import reactLight from "../../units/session-project-scroller/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const id = (name: string) => `session-project-scroller-${name}`;
const part = (state: string, name: string) => `id:${id(state)}-${name}`;
const open = (state: string) => openUnit("session-project-scroller", {}, { state: id(state) });

describe("SessionProjectScroller", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty scroller matches React in ${scheme}`, async () => {
      const app = await openUnit("session-project-scroller", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id("base"));
      const actual = app.layout(`id:${id("base")}`);
      expect(expected).toBeDefined();
      expect(actual).toBeDefined();
      if (!expected || !actual) return;
      expectReactBox({ id: expected?.testID, height: actual.height }, { id: expected?.testID, height: expected.bounds.height });
      expect(actual.width).toBe(expected.bounds.width);
      expectReactBox({ id: id("base"), fill: app.viewStyle(`id:${id("base")}`)?.backgroundColor ?? null }, {
        id: id("base"), fill: expected.background,
      });
      expect(app.texts()).toContain(t("sessions.sidebar.sections.empty"));
    });
  }

  test("Show more adds Show fewer and that action restores the initial limit", async () => {
    const app = await open("show");
    const more = part("show", "show-control-more");
    const fewer = part("show", "show-control-fewer");
    expect(app.accessibility(more)?.name).toBe(t("sessions.sidebar.group.showMore"));
    expect(app.count(fewer)).toBe(0);
    await app.press(more);
    expect(app.accessibility(fewer)?.name).toBe(t("sessions.sidebar.group.showFewer"));
    await app.press(fewer);
    expect(app.count(fewer)).toBe(0);
  });

  test("the sticky Pages header stays above an Archive row scrolling under it", async () => {
    const app = await openUnit("session-project-scroller", {}, { pages: "true" });
    const header = "text:Pages";
    const archive = "label:Archive";
    const initial = app.layout(header);
    if (!initial) throw new Error("Missing Pages header");
    const center = initial.y + initial.height / 2;
    expect(app.layout(archive)?.y ?? 0).toBeGreaterThan(center);

    await app.scroll(part("base", "scroll"), 84);
    await app.waitUntil(() => (app.layout(archive)?.y ?? Infinity) < center);
    // Headless layout reports a row's place in the list, not where the scroll view pins it.
    if (!headless(app)) expect(app.layout(header)?.y).toBe(initial.y);
    await app.press(header);
    expect(probeCount(app, "toggle-pages")).toBe(1);
    expect(probeCount(app, "archive")).toBe(0);
  });

  test("the selected single-project projection stays in the scroller", async () => {
    const app = await open("single");
    expect(app.texts()).toContain("Second project");
    expect(app.texts()).not.toContain("The OpenChamber project with a long name");
  });

  test("a search with a match only in managed chats keeps the match visible", async () => {
    const app = await open("top-match");
    expect(app.texts()).toContain(topMatchTitle);
    expect(app.texts()).not.toContain(t("sessions.sidebar.group.empty.noArchivedSessions"));
    const empty = await open("search-empty");
    expect(empty.texts()).toContain(t("sessions.sidebar.group.empty.noArchivedSessions"));
  });

  test("the retry action receives the failed group and its directory", async () => {
    const app = await open("load-failed");
    await app.press(part("load-failed", "status-retry"));
    expect(probeCount(app, "retry:/workspace/chamber:a:main")).toBe(1);
    const pending = await open("loading");
    expect(pending.count(part("loading", "status-retry"))).toBe(0);
  });

  test("grant and trust apply to the requested directory", async () => {
    const denied = await open("permission-denied");
    await denied.press(part("permission-denied", "status-grant"));
    expect(probeCount(denied, "grant:/workspace/chamber")).toBe(1);
    const paused = await open("trust-paused");
    expect(paused.count(part("trust-paused", "status-retry"))).toBe(0);
    await paused.press(part("trust-paused", "status-trust"));
    expect(probeCount(paused, "trust:/workspace/chamber")).toBe(1);
  });
});
