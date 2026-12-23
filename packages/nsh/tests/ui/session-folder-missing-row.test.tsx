import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { checkout, folderMissingStates, missingRemote } from "../../src/ui/session-folder-missing-row.states";
import reactDark from "../../units/session-folder-missing-row/react.dark.layout.json";
import reactLight from "../../units/session-folder-missing-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:folder-missing-${part}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the missing-folder rows match their React layout in ${scheme}`, async () => {
    const app = await openUnit("session-folder-missing-row", { colorScheme: scheme });
    for (const state of folderMissingStates) {
      const row = reference.nodes.find((node: { testID: string | null }) => node.testID === `folder-missing-${state.id}`);
      expect(row).toBeDefined();
      expect(app.count(id(state.id))).toBe(1);
      expectReactBox({ id: row?.testID, height: app.layout(id(state.id))?.height }, { id: row?.testID, height: row?.bounds.height });
      expectReactBox({ id: `folder-missing-${state.id}`, fill: app.viewStyle(id(state.id))?.backgroundColor ?? null }, {
        id: `folder-missing-${state.id}`, fill: row?.background,
      });
    }
    expect(app.texts()).toContain("Folder lost-worktree no longer exists");
    expect(app.texts()).toContain("Folder lost-worktree no longer exists on Fixture runner");
  });
}

test("the local action supports keyboard activation while the busy action is disabled", async () => {
  const app = await openUnit("session-folder-missing-row");
  expect(app.accessibility(id("local-action"))).toMatchObject({ role: "button", name: "Move session", disabled: false });
  expect(app.accessibility(id("busy-action"))).toMatchObject({ role: "button", name: "Move session", disabled: true });
  await expect(app.press(id("busy-action"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor(id("local-dialog"));
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(id("local-dialog")) === 0);
});

test("the machine action moves the correct tree once and hides when no checkout is known", async () => {
  const app = await openUnit("session-folder-missing-row");
  const action = id("remote-action");
  expect(app.accessibility(action)).toMatchObject({ role: "button", name: "Move to the main checkout", disabled: false });
  expect(app.count(id("no-checkout-action"))).toBe(0);
  expect(app.count(id("rtl-action"))).toBe(0);
  expect(app.layout(id("rtl-frame"))?.width).toBe(235);
  await app.press(action);
  expect(probeCount(app, `move:remote:remote-child:${missingRemote}:${checkout}`)).toBe(1);
  expect(app.accessibility(action)?.disabled).toBe(true);
  expect(app.count(id("local-dialog"))).toBe(0);
});
