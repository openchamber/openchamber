import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { titlebarLeftControlsStates } from "../../src/ui/titlebar-left-controls.states";
import reactDark from "../../units/titlebar-left-controls/react.dark.layout.json";
import reactLight from "../../units/titlebar-left-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = titlebarLeftControlsStates.filter((state) => !state.behaviorOnly);
const ids = states.flatMap((state) => ["", "-cluster", "-sidebar", "-new-session"].map((suffix) => `${state.id}${suffix}`));

describe("TitlebarLeftControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every control is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("titlebar-left-controls", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("the sidebar toggle is a named toggle button that flips the sidebar", async () => {
    const app = await openUnit("titlebar-left-controls");
    expect(app.accessibility("id:titlebar-sidebar")).toMatchObject({ role: "button", name: t("header.actions.openSessionsAria"), pressed: "false" });
    await app.press("id:titlebar-sidebar");
    expect(app.accessibility("id:titlebar-sidebar")?.pressed).toBe("true");
  });

  test("an open sidebar shows its toggle pressed", async () => {
    const app = await openUnit("titlebar-left-controls", {}, { sidebar: "open" });
    expect(app.accessibility("id:titlebar-sidebar")?.pressed).toBe("true");
  });

  test("new session is offered while session tabs are off, and hidden while they are on", async () => {
    const off = await openUnit("titlebar-left-controls");
    expect(off.accessibility("id:titlebar-new-session")).toMatchObject({ role: "button", name: t("sessions.sidebar.header.actions.newSession") });
    const on = await openUnit("titlebar-left-controls", {}, { tabs: "on" });
    expect(on.count("id:titlebar-new-session")).toBe(0);
  });

  test("the toggle's tooltip names its shortcut", async () => {
    const app = await openUnit("titlebar-left-controls");
    await app.hover("id:titlebar-sidebar");
    await app.waitUntil(() => app.texts().includes(t("header.actions.openSessionsWithShortcut", { shortcut: "⌘B" })));
  });

  test("hovering New session shows its titlebar tooltip", async () => {
    const app = await openUnit("titlebar-left-controls");
    const trigger = "id:titlebar-new-session";
    await app.hover(trigger);
    await app.waitFor(`${trigger}-tooltip >> text:${t("sessions.sidebar.header.actions.newSession")}`);
  });

  test("frameless chrome adds the app menu button, which opens the menu once", async () => {
    const app = await openUnit("titlebar-left-controls", {}, { behavior: "true" });
    expect(app.count("id:titlebar-app-menu")).toBe(0);
    expect(app.accessibility("id:titlebar-frameless-app-menu")?.name).toBe(t("header.actions.openAppMenuAria"));
    await app.press("id:titlebar-frameless-app-menu");
    expect(probeCount(app, "titlebar-frameless:app-menu")).toBe(1);
  });

  test("an open sidebar caps the controls to its width; a closed one drops the cap", async () => {
    const open = await openUnit("titlebar-left-controls", {}, { sidebar: "open" });
    expect((open.layout("id:titlebar-narrow")?.width ?? Infinity) <= 56).toBe(true);
    const closed = await openUnit("titlebar-left-controls");
    expect((closed.layout("id:titlebar-narrow")?.width ?? 0) > 56).toBe(true);
  });

  for (const sidebar of ["open", "closed"] as const) {
    test(`New session is the same icon-only button with the sidebar ${sidebar}`, async () => {
      const app = await openUnit("titlebar-left-controls", {}, { sidebar });
      expect(app.accessibility("id:titlebar-new-session")).toMatchObject({ role: "button", name: t("sessions.sidebar.header.actions.newSession") });
      expect(app.layout("id:titlebar-new-session")).toMatchObject({ width: 24, height: 24 });
      expect(app.texts()).not.toContain(t("sessions.sidebar.header.actions.newSession"));
    });
  }

  test("New session opens a new session draft once", async () => {
    const app = await openUnit("titlebar-left-controls");
    await app.press("id:titlebar-new-session");
    expect(probeCount(app, "new-session-draft-opened")).toBe(1);
  });

  test("the sidebar toggle flips back when pressed again", async () => {
    const app = await openUnit("titlebar-left-controls");
    await app.press("id:titlebar-sidebar");
    await app.press("id:titlebar-sidebar");
    expect(app.accessibility("id:titlebar-sidebar")?.pressed).toBe("false");
  });

  test("the cluster reports its width", async () => {
    const app = await openUnit("titlebar-left-controls");
    const width = Math.round(app.layout("id:titlebar-cluster")?.width ?? 0);
    expect(probeCount(app, `titlebar:width:${width}`)).toBeGreaterThan(0);
  });
});
