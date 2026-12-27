import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { terminalSequenceForKey } from "@/lib/terminalInput";

import { t } from "../../src/lib/i18n";
import { TERMINAL_VIEW_ID, terminalViewState, terminalViewStates } from "../../src/ui/terminal-view.states";
import reactDark from "../../units/terminal-view/react.dark.layout.json";
import reactLight from "../../units/terminal-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const part = (name: string) => `id:${TERMINAL_VIEW_ID}-${name}`;
const open = (state: string) => openUnit("terminal-view", {}, { state: `terminal-view-${state}` });

describe("TerminalView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("terminal-view", { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("every state is reachable by its own unit name, as the React fixture reads it", async () => {
    for (const state of terminalViewStates) {
      const app = await openUnit("terminal-view", {}, { state: state.id });
      expect({ id: state.id, shown: app.shows(`id:${TERMINAL_VIEW_ID}`) }).toEqual({ id: state.id, shown: true });
    }
    expect(terminalViewState(undefined).id).toBe("terminal-view-tabs");
  });

  test("shows React's texts", async () => {
    const app = await openUnit("terminal-view");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without a session it asks for one; without a directory it offers a retry", async () => {
    const empty = await open("no-context");
    expect(empty.texts()).toContain(t("terminalView.empty.selectSession"));
    const noDirectory = await open("no-directory");
    expect(noDirectory.texts()).toContain(t("terminalView.empty.noWorkingDirectoryForSession"));
    expect(noDirectory.accessibility(part("retry"))).toMatchObject({ role: "button", label: t("terminalView.actions.retry") });
    expect(noDirectory.layout(part("retry"))?.height).toBe(28);
    await noDirectory.press(part("retry"));
    expect(probeCount(noDirectory, "restart")).toBe(1);
  });

  test("the header holds the tabs and the named actions, each running once", async () => {
    const app = await open("tabs");
    expect(app.accessibility(part("restart"))?.label).toBe(t("terminalView.actions.restart"));
    await app.press(part("restart"));
    expect(probeCount(app, "restart")).toBe(1);
    expect(app.accessibility(part("attach"))?.label).toBe(t("terminalView.actions.attachSelection"));
    expect(app.accessibility(part("copy"))?.label).toBe(t("terminalView.actions.copySelection"));
    expect(app.count(part("paste"))).toBe(0);
    expect(app.count(part("preview"))).toBe(0);
  });

  test("an action tab cannot be restarted and offers its preview", async () => {
    const app = await open("action-tab");
    expect(app.accessibility(part("restart"))?.disabled).toBe(true);
    await app.press(part("preview"));
    expect(probeCount(app, "preview:http://localhost:5173")).toBe(1);
  });

  test("right-clicking a tab offers React's rename and close; an action tab only close", async () => {
    const app = await open("tabs");
    await app.rightClick(part("tabs-strip-t1"));
    expect(app.accessibility(part("tab-menu-rename"))).toMatchObject({ role: "menuitem", label: t("terminalView.tabs.menu.rename") });
    await app.press(part("tab-menu-rename"));
    expect(app.shows(part("rename"))).toBe(true);
    await app.press(part("rename-cancel"));
    await app.rightClick(part("tabs-strip-t2"));
    expect(app.count(part("tab-menu-rename"))).toBe(0);
    await app.press(part("tab-menu-close"));
    expect(probeCount(app, "close:t2")).toBe(1);
  });

  test("a right-clicked tab's menu highlights no item until the first Down goes to Rename", async () => {
    const app = await open("tabs");
    await app.rightClick(part("tabs-strip-t1"));
    const fill = () => app.viewStyle(part("tab-menu-rename"))?.backgroundColor ?? null;
    expect(fill()).toBe(null);
    await app.keyboard.press("down");
    expect(fill()).not.toBe(null);
    await app.keyboard.press("enter");
    expect(app.shows(part("rename"))).toBe(true);
  });

  test("a single-terminal runtime has no tab header", async () => {
    const app = await open("single");
    expect(app.count(part("header"))).toBe(0);
  });

  test("quick keys send their sequences, and a held modifier applies to the next key once", async () => {
    const app = await open("quick-keys");
    await app.press(part("key-esc"));
    expect(probeCount(app, `input:${JSON.stringify("\u001b")}`)).toBe(1);
    expect(app.accessibility(part("key-ctrl"))?.label).toBe(t("terminalView.quickKeys.controlModifierAria"));
    await app.press(part("key-ctrl"));
    expect(app.accessibility(part("key-ctrl"))?.pressed).toBe("true");
    await app.press(part("key-ctrl"));
    expect(app.accessibility(part("key-ctrl"))?.pressed).toBe("false");
    await app.press(part("key-ctrl"));
    await app.press(part("key-up"));
    expect(probeCount(app, `input:${JSON.stringify(terminalSequenceForKey("arrow-up", "ctrl"))}`)).toBe(1);
    expect(app.accessibility(part("key-ctrl"))?.pressed).toBe("false");
    await app.press(part("key-up"));
    expect(probeCount(app, `input:${JSON.stringify(terminalSequenceForKey("arrow-up", null))}`)).toBe(1);
  });

  test("on a touch device the quick keys sit at the bottom and paste is offered", async () => {
    const app = await open("touch");
    expect(app.shows(part("quick-keys"))).toBe(true);
    expect(app.accessibility(part("paste"))?.label).toBe(t("terminalView.actions.paste"));
    const header = app.layout(part("header"));
    const keys = app.layout(part("quick-keys"));
    expect((keys?.y ?? 0) > (header?.y ?? 0)).toBe(true);
    // React's row scrolls sideways on a narrow phone rather than wrapping or clipping.
    expect(app.count(part("quick-keys-scroll"))).toBe(1);
    expect(app.layout(part("key-enter"))?.y).toBe(app.layout(part("key-esc"))?.y);
  });

  test("on a phone the tabs fold into the tabs sheet's trigger, as React's TerminalTabsBar does", async () => {
    const phone = await openUnit("terminal-view", { platform: "ios", width: 390, height: 844 }, { state: "terminal-view-touch" });
    expect(phone.count(part("tabs-strip"))).toBe(0);
    expect(phone.texts()).toContain("zsh");
    const desktop = await open("touch");
    expect(desktop.count(part("tabs-strip"))).toBe(1);
  });

  test("on a phone renaming a tab opens React's bottom sheet", async () => {
    const app = await openUnit("terminal-view", { platform: "ios", width: 390, height: 844 }, { state: "terminal-view-touch" });
    await app.press(part("tabs-sheet"));
    await app.press(part("tabs-sheet-rename-t1"));
    const dialog = app.layout(part("rename"));
    expect(app.shows(part("rename"))).toBe(true);
    expect((dialog?.y ?? 0) > 844 / 2).toBe(true);
  });

  test("a connection error shows at the bottom, with hard restart on touch when it is fatal", async () => {
    const app = await open("error");
    expect(app.texts()).toContain(t("terminalView.error.connectionFailed", { message: "socket refused" }));
    expect(app.accessibility(part("key-esc"))?.disabled).toBe(true);
    await app.press(part("hard-restart"));
    expect(probeCount(app, "hard-restart")).toBe(1);
  });

  test("an unreachable terminal says so and retries once", async () => {
    const app = await open("unreachable");
    expect(app.texts()).toContain(t("terminalView.error.cannotConnect"));
    await app.press(part("try-again"));
    expect(probeCount(app, "retry-connection")).toBe(1);
  });

  test("inside a panel zone a tab's menu also moves the terminal to another side, as React's does", async () => {
    const outside = await open("tabs");
    await outside.rightClick(part("tabs-strip-t1"));
    expect(outside.shows(part("tab-menu-close"))).toBe(true);
    expect(outside.count(part("tab-menu-move-bottom"))).toBe(0);

    const app = await openUnit("terminal-view", {}, { state: "terminal-view-tabs", zone: "true" });
    await app.rightClick(part("tabs-strip-t1"));
    const rows = ["tab-menu-rename", "tab-menu-close", "tab-menu-move-left", "tab-menu-move-bottom"].map((name) => app.layout(part(name))?.y ?? -1);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(rows).not.toContain(-1);
    expect(app.count(part("tab-menu-move-right"))).toBe(0);
    await app.press(part("tab-menu-move-bottom"));
    expect(probeCount(app, "move:terminal:bottom")).toBe(1);
  });

  for (const [contextWindow, name] of [["false", "Move panel to the bottom"], ["true", "Move panel to the center"]] as const) {
    test(`a tab's menu says "${name}" ${contextWindow === "true" ? "in the detached panel window" : "in the main window"}`, async () => {
      const app = await openUnit("terminal-view", {}, { state: "terminal-view-tabs", zone: "true", contextWindow });
      await app.rightClick(part("tabs-strip-t1"));
      expect(app.accessibility(part("tab-menu-move-bottom"))?.name).toBe(name);
    });
  }
});
