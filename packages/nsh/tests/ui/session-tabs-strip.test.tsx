import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import {
  SESSION_TABS_ACTIVE_ID,
  SESSION_TABS_FAILED_ID,
  SESSION_TABS_PENDING_ID,
  SESSION_TABS_QUESTION_ID,
  SESSION_TABS_RENAMING_ID,
  SESSION_TABS_UNREAD_ID,
  sessionTabsStripStates,
  sessionTabsTabIds,
} from "../../src/ui/session-tabs-strip.states";
import reactDark from "../../units/session-tabs-strip/react.dark.layout.json";
import reactLight from "../../units/session-tabs-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

// The widest strip is 1500 px, and the host lists nothing beyond the window.
const WINDOW = { width: 1540, height: 800 };
const states = [...sessionTabsStripStates];
const base = states[0].id;
const suppressed = states[1].id;
const tab = (strip: string, sessionId: string) => `id:${strip}-tab-${sessionId}-tab`;
const current = (app: { accessibility(selector: string): { selected?: boolean } | null | undefined }) =>
  sessionTabsTabIds.find((sessionId) => app.accessibility(tab(base, sessionId))?.selected === true);

describe("SessionTabsStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-tabs-strip", { ...WINDOW, colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("session-tabs-strip-")) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the strip is a tablist and only the current session's tab is selected", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    const strip = app.accessibility(`id:${base}`);
    expect({ role: strip?.role, name: strip?.label }).toEqual({ role: "tablist", name: t("header.sessionTabs.stripAria") });
    for (const sessionId of sessionTabsTabIds) {
      const node = app.accessibility(tab(base, sessionId));
      expect({ sessionId, role: node?.role, selected: node?.selected }).toEqual({
        sessionId, role: "tab", selected: sessionId === SESSION_TABS_ACTIVE_ID,
      });
    }
  });

  test("an untitled session reads as untitled", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    expect(app.texts()).toContain(t("sessions.sidebar.session.untitled"));
  });

  test("a session waiting on a permission says so", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    expect(app.accessibility(`id:${base}-tab-${SESSION_TABS_PENDING_ID}-pending`)?.label).toBe(
      t("sessions.sidebar.session.status.permissionRequired"),
    );
  });

  test("a session waiting on a question says so, and one being renamed says it is generating", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    expect(app.accessibility(`id:${base}-tab-${SESSION_TABS_QUESTION_ID}-pending`)?.label).toBe(
      t("sessions.sidebar.session.status.questionPending"),
    );
    expect(app.accessibility(`id:${base}-tab-${SESSION_TABS_RENAMING_ID}-renaming`)?.label).toBe(t("sessions.aiRename.generating"));
    expect(app.count(`id:${base}-tab-${SESSION_TABS_RENAMING_ID}-pending`)).toBe(0);
    expect(app.count(`id:${base}-tab-${SESSION_TABS_FAILED_ID}-pending`)).toBe(0);
  });

  test("Alt-press toggles read on the tab with its unread state, Shift-press opens it beside, and neither selects", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    await app.keyboard.down("alt");
    await app.press(tab(base, SESSION_TABS_UNREAD_ID));
    await app.keyboard.up("alt");
    expect(probeCount(app, `${base}:toggleRead:${SESSION_TABS_UNREAD_ID}:true`)).toBe(1);
    await app.keyboard.down("shift");
    await app.press(tab(base, SESSION_TABS_FAILED_ID));
    await app.keyboard.up("shift");
    expect(probeCount(app, `${base}:sidePanel:${SESSION_TABS_FAILED_ID}:/workspace/openchamber:Nightly import`)).toBe(1);
    expect(current(app)).toBe(SESSION_TABS_ACTIVE_ID);
  });

  test("closing the current tab makes the next one current", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    await app.hover(tab(base, SESSION_TABS_ACTIVE_ID));
    await app.press(`id:${base}-tab-${SESSION_TABS_ACTIVE_ID}-close`);
    expect(probeCount(app, `${base}:close:${SESSION_TABS_ACTIVE_ID}`)).toBe(1);
    await app.waitUntil(() => app.count(tab(base, SESSION_TABS_ACTIVE_ID)) === 0);
    expect(current(app)).toBe(SESSION_TABS_UNREAD_ID);
  });

  test("pressing another tab makes it the current session", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    await app.press(tab(base, SESSION_TABS_UNREAD_ID));
    await app.waitUntil(() => app.accessibility(tab(base, SESSION_TABS_UNREAD_ID))?.selected === true);
    expect(app.accessibility(tab(base, SESSION_TABS_ACTIVE_ID))?.selected).toBe(false);
    expect(app.accessibility(tab(states[2].id, SESSION_TABS_UNREAD_ID))?.selected).toBe(true);
  });

  test("pressing the current tab keeps it current", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    await app.press(tab(base, SESSION_TABS_ACTIVE_ID));
    expect(app.accessibility(tab(base, SESSION_TABS_ACTIVE_ID))?.selected).toBe(true);
  });

  test("the close button closes its own tab once", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    const close = `id:${base}-tab-${SESSION_TABS_UNREAD_ID}-close`;
    const node = app.accessibility(close);
    expect({ role: node?.role, name: node?.label }).toEqual({ role: "button", name: t("header.sessionTabs.closeTab") });
    await app.press(close);
    expect(probeCount(app, `${base}:close:${SESSION_TABS_UNREAD_ID}`)).toBe(1);
    expect(probeCount(app, `${base}:close:${SESSION_TABS_ACTIVE_ID}`)).toBe(0);
  });

  test("suppressed controls leave the current tab without a close button", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    expect(app.count(`id:${suppressed}-tab-${SESSION_TABS_ACTIVE_ID}-close`)).toBe(0);
    expect(app.count(`id:${suppressed}-tab-${SESSION_TABS_UNREAD_ID}-close`)).toBe(1);
  });

  test("a strip with a current tab registers itself as the close target", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    for (const state of states) expect(probeCount(app, `${state.id}:registerCloseTarget`) >= 1).toBe(true);
  });

  test("the new session button is named and opens a draft tab", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    const button = app.accessibility(`id:${base}-new`);
    expect({ role: button?.role, name: button?.label }).toEqual({ role: "button", name: t("sessions.sidebar.header.actions.newSession") });
    await app.press(`id:${base}-new`);
    await app.waitFor(`id:${base}-draft`);
    expect(app.texts()).toContain(t("sessions.switcher.draftTitle"));
  });

  test("hovering an inactive tab shows its close button", async () => {
    const app = await openUnit("session-tabs-strip", WINDOW);
    const close = `id:${base}-tab-${SESSION_TABS_UNREAD_ID}-close`;
    expect(app.viewStyle(close)?.opacity ?? 0).toBe(0);
    await app.hover(tab(base, SESSION_TABS_UNREAD_ID));
    await app.waitUntil(() => (app.viewStyle(close)?.opacity ?? 0) === 1);
  });
});
