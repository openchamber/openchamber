import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";
import { literal } from "../helpers/selector";
import { expectReactText } from "../helpers/react-text";

import { mobileProjectEditSurfaceStates } from "../../src/ui/mobile-project-edit-surface.states";
import reactDark from "../../units/mobile-project-edit-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-project-edit-surface/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = (state: string) => `mobile-project-edit-surface-${state}`;
const target = (state: string, part: string) => `id:${prefix(state)}-${part}`;
// The surface draws its header first and the project fields only after it has slid in.
const openState = async (state: string, options: Pick<OpenOptions, "colorScheme"> = {}) => {
  const id = prefix(state);
  const frame = mobileProjectEditSurfaceStates.find((entry) => entry.id === id);
  if (!frame) throw new Error(`Unknown mobile project fixture ${id}`);
  const app = await openUnit("mobile-project-edit-surface", { ...options, width: frame.width, height: frame.height }, { state: id });
  if (frame.options.open !== false) await app.waitFor(target(state, frame.project ? "name" : "save"));
  return app;
};

describe("MobileProjectEditSurface", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the visible preview and controls match React's height and fill, ${scheme}`, async () => {
      const app = await openState("default", { colorScheme: scheme });
      for (const part of ["preview", "color-none", "icon-none", "save"]) {
        const id = `${prefix("default")}-${part}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openState("default");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("does not show a closed surface or save when the project name is blank", async () => {
    const closed = await openState("closed");
    expect(closed.count(target("closed", "save"))).toBe(0);
    const none = await openState("no-project");
    expect(none.accessibility(target("no-project", "save"))?.disabled).toBe(true);
    expect(none.count(target("no-project", "name"))).toBe(0);
    const empty = await openState("empty-name");
    expect(empty.accessibility(target("empty-name", "save"))).toMatchObject({ role: "button", name: "Save", disabled: true });
  });

  test("saves the trimmed name, picked icon, color and image background once", async () => {
    const app = await openState("default");
    const name = target("default", "name");
    expect(app.value(name)).toBe("Sample project");
    await app.clear(name);
    await app.type(name, "  New name  ");
    const color = target("default", "color-0");
    const icon = target("default", "icon-rocket");
    expect(app.accessibility(icon)).toMatchObject({ role: "button", name: "Rocket" });
    expect(app.accessibility(color)?.role).toBe("button");
    await app.press(color);
    await app.press(icon);
    await app.press(target("default", "save"));
    const id = prefix("default");
    const call = `${id}:save:${id}:{"label":"New name","icon":"rocket","color":"#e5484d","iconBackground":"#e5484d"}`;
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.count(target("default", "name"))).toBe(0);
    expect(probeCount(app, `${id}:close`)).toBe(1);
  });

  test("Escape closes the edit without saving and does not trigger a second close", async () => {
    const app = await openState("default");
    await app.type(target("default", "name"), " draft");
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, `${prefix("default")}:close`) === 1);
    expect(app.count(target("default", "save"))).toBe(0);
    const call = `${prefix("default")}:save:${prefix("default")}:{"label":"Sample project draft","icon":null,"color":null}`;
    expect(probeCount(app, call)).toBe(0);
  });

  test("does not start discovery twice while the favicon lookup is pending", async () => {
    const app = await openState("discovery-pending");
    const button = target("discovery-pending", "discover");
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Discover Favicon", disabled: false });
    await app.press(button);
    expect(app.accessibility(button)).toMatchObject({ name: "Discovering...", disabled: true });
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    const id = prefix("discovery-pending");
    await app.waitUntil(() => probeCount(app, `${id}:discover:${id}`) === 1);
  });

  test("removing the existing image hides its action and clears the preview", async () => {
    const app = await openState("image");
    const id = prefix("image");
    await app.waitFor(target("image", "image"));
    await app.press(target("image", "remove-image"));
    await app.waitUntil(() => probeCount(app, `${id}:remove-icon:${id}`) === 1);
    expect(app.count(target("image", "image"))).toBe(0);
    expect(app.count(target("image", "remove-image"))).toBe(0);
  });

  test("shows branch, label or path; hides the delete action while removing", async () => {
    const app = await openState("worktrees");
    expect(app.count(`${target("worktrees", "worktree-0")} >> text:feature`)).toBe(1);
    expect(app.count(`${target("worktrees", "worktree-1")} >> text:Docs`)).toBe(1);
    expect(app.count(`${target("worktrees", "worktree-2")} >> text:${literal("/projects/worktrees/worktrees/notes")}`)).toBe(1);
    expect(app.accessibility(target("worktrees", "worktree-0-delete"))?.role).toBe("button");
    await app.press(target("worktrees", "worktree-0-delete"));
    await app.waitFor("text:Delete worktree?");
    const removing = await openState("worktrees-removing");
    expect(removing.count(target("worktrees-removing", "worktree-0-delete"))).toBe(0);
    expect(removing.accessibility(target("worktrees-removing", "worktree-0"))?.busy).toBe(true);
  });

  test("keeps an unread spaces list distinct from an empty or populated list", async () => {
    const loading = await openState("spaces-loading");
    expect(loading.count(target("spaces-loading", "spaces"))).toBe(1);
    const empty = await openState("spaces-empty");
    expect(empty.texts()).not.toEqual(loading.texts());
    const populated = await openState("spaces-populated");
    expect(populated.texts()).toContain("Documentation");
  });
});
