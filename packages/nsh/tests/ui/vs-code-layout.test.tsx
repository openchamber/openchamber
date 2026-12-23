import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { first, refused, second } from "../../src/ui/vs-code-layout.states";
import reactDark from "../../units/vs-code-layout/react.dark.layout.json";
import reactLight from "../../units/vs-code-layout/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (state: string) => `vs-code-layout-${state}`;
const part = (state: string, suffix: string) => `id:${id(state)}-${suffix}`;
const open = (state: string) => openUnit("vs-code-layout", {}, { state: id(state) });
const field = (state: string) => part(state, "rename-field");
async function rename(app: App, state = "base") {
  await app.press(part(state, "actions"));
  await app.press(part(state, "rename-action"));
  await app.waitFor(field(state));
}
async function edit(app: App, value: string, state = "base") {
  await app.clear(field(state));
  await app.type(field(state), value);
}
async function shortcut(app: App) {
  await app.keyboard.press("mod+k");
  await app.keyboard.press("r");
}

describe("VSCodeLayout", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the editor frame matches React in ${scheme}`, async () => {
      const app = await openUnit("vs-code-layout", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id("base"));
      const actual = app.layout(`id:${id("base")}`);
      expect(expected).toBeDefined();
      expect(actual).toBeDefined();
      if (!expected || !actual) return;
      expect(actual.width).toBe(expected.bounds.width);
      expectReactBox({ id: expected?.testID, height: actual.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id: id("base"), fill: app.viewStyle(`id:${id("base")}`)?.backgroundColor ?? null }, {
        id: id("base"), fill: expected.background,
      });
      expect(app.texts()).toContain(first.title);
    });
  }

  test("the editor asks once for the second chat's actual directory from the global index", async () => {
    const app = await open("initial");
    await app.waitUntil(() => app.texts().includes(second.title));
    expect(probeCount(app, `initial:${second.id}:${second.directory}`)).toBe(1);
    expect(probeCount(app, `initial:${first.id}:${first.directory}`)).toBe(0);
    expect(app.texts()).not.toContain(first.title);
  });

  test("work status toggles the overlay when narrow and the panel when it fits", async () => {
    const overlay = await open("overlay");
    await overlay.press(part("overlay", "work-toggle"));
    expect(probeCount(overlay, "overlay:true")).toBe(1);
    expect(probeCount(overlay, "enabled:false")).toBe(0);
    const panel = await open("work-status");
    await panel.press(part("work-status", "work-toggle"));
    expect(probeCount(panel, "enabled:false")).toBe(1);
    expect(probeCount(panel, "overlay:true")).toBe(0);
  });

  test("Rename opens for the current chat, and Enter saves its trimmed title", async () => {
    const app = await open("base");
    expect(app.accessibility(part("base", "actions"))?.name).toBe(t("header.sessionActions.openAria"));
    await rename(app);
    expect(app.value(field("base"))).toBe(first.title);
    expect(app.accessibility(field("base"))?.name).toBe(t("sessions.sidebar.session.menu.rename"));
    await edit(app, "  Renamed chat  ");
    await app.keyboard.press("enter");
    expect(probeCount(app, "rename:first:Renamed chat")).toBe(1);
    expect(app.count(field("base"))).toBe(0);
    expect(app.shows(part("base", "switcher"))).toBe(true);
    expect(app.texts()).toContain("Renamed chat");
    const empty = await open("empty");
    expect(empty.count(part("empty", "actions"))).toBe(0);
  });

  test("Escape, unchanged input and blank input close without a write", async () => {
    const app = await open("base");
    await rename(app);
    await edit(app, "Discarded");
    await app.keyboard.press("escape");
    expect(app.count(field("base"))).toBe(0);
    expect(probeCount(app, "rename:first:Discarded")).toBe(0);
    await rename(app);
    await app.keyboard.press("enter");
    expect(app.count(field("base"))).toBe(0);
    expect(probeCount(app, `rename:first:${first.title}`)).toBe(0);
    await rename(app);
    await edit(app, "   ");
    await app.keyboard.press("enter");
    expect(app.count(field("base"))).toBe(0);
    expect(probeCount(app, "rename:first:")).toBe(0);
  });

  test("outside press saves to the original chat and switching sessions discards the field", async () => {
    const app = await open("base");
    await rename(app);
    await edit(app, "Saved by click");
    await app.press(part("base", "outside"));
    expect(probeCount(app, "rename:first:Saved by click")).toBe(1);
    await rename(app);
    await edit(app, "Old session draft");
    await app.keyboard.press("f8");
    expect(app.count(field("base"))).toBe(0);
    expect(app.texts()).toContain(second.title);
    await app.keyboard.press("f8");
    await app.press(part("base", "outside"));
    expect(probeCount(app, "rename:first:Old session draft")).toBe(0);
    expect(probeCount(app, "rename:second:Old session draft")).toBe(0);
  });

  test("the rename shortcut belongs to the visible chat header with a session", async () => {
    const app = await open("compact-chat");
    await shortcut(app);
    expect(app.value(field("compact-chat"))).toBe(first.title);
    await edit(app, "From the shortcut", "compact-chat");
    await app.keyboard.press("enter");
    expect(probeCount(app, "rename:first:From the shortcut")).toBe(1);
    await app.press(part("compact-chat", "back"));
    await shortcut(app);
    expect(app.count(field("compact-chat"))).toBe(0);
    const draft = await open("draft");
    await shortcut(draft);
    expect(draft.count(field("draft"))).toBe(0);
  });

  test("a failed rename closes the field and reports the server message", async () => {
    const app = await open("rename-failure");
    await rename(app, "rename-failure");
    await edit(app, "Refused title", "rename-failure");
    await app.keyboard.press("enter");
    expect(app.count(field("rename-failure"))).toBe(0);
    expect(probeCount(app, "rename:first:Refused title")).toBe(1);
    expect(app.texts()).toContain(t("sessions.sidebar.session.rename.error", { detail: refused }));
  });

  test("wide sidebar toggles, and a drag persists the resize width", async () => {
    const app = await open("expanded");
    const pane = part("expanded", "sidebar-pane");
    expect(app.layout(pane)?.width).toBe(280);
    await app.drag(part("expanded", "resize"), { x: 20 });
    expect(app.layout(pane)?.width).toBe(300);
    await app.press(part("expanded", "toggle-sidebar"));
    expect(app.count(pane)).toBe(0);
    await app.press(part("expanded", "toggle-sidebar"));
    expect(app.layout(pane)?.width).toBe(300);
  });
});
