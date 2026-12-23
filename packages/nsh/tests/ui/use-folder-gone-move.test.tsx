import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { folderGoneChild, folderGoneMoveStates, folderGoneRoot, goneCheckout, goneRemote } from "../../src/ui/use-folder-gone-move.states";
import reactDark from "../../units/use-folder-gone-move/react.dark.layout.json";
import reactLight from "../../units/use-folder-gone-move/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const action = (id: string) => `id:folder-gone-${id}-action`;
const requested = `${folderGoneRoot.id}:${folderGoneChild.id}:${goneRemote}:${goneCheckout}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the hook's controls and frames match React in ${scheme}`, async () => {
    const app = await openUnit("use-folder-gone-move", { colorScheme: scheme });
    for (const state of folderGoneMoveStates) {
      const base = `folder-gone-${state.id}`;
      const frame = reference.nodes.find((node: { testID: string | null }) => node.testID === `${base}-frame`);
      expect(frame).toBeDefined();
      expect(app.count(`id:${base}-frame`)).toBe(1);
      expectReactBox({ id: frame?.testID, height: app.layout(`id:${base}-frame`)?.height }, { id: frame?.testID, height: frame?.bounds.height });
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === `${base}-action`);
      if (state.id === "unknown" || state.id === "no-session") {
        expect(expected).toBeUndefined();
        expect(app.count(action(state.id))).toBe(0);
        continue;
      }
      expect(expected).toBeDefined();
      expect(app.count(action(state.id))).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(action(state.id))?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: `${base}-action`, fill: app.viewStyle(action(state.id))?.backgroundColor ?? null }, {
        id: `${base}-action`, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("Move session");
    expect(app.texts()).toContain("Move to the main checkout");
  });
}

test("local movement opens a project dialog from the keyboard and dismisses with Escape", async () => {
  const app = await openUnit("use-folder-gone-move");
  expect(app.accessibility(action("local"))).toMatchObject({ role: "button", name: "Move session", disabled: false });
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("id:folder-gone-local-dialog");
  expect(app.accessibility("role:dialog[Move session]")?.name).toBe("Move session");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:folder-gone-local-dialog") === 0);
  expect(probeCount(app, requested)).toBe(0);
});

test("a machine move reads the root and moves exactly its descendants to the resolved checkout", async () => {
  const app = await openUnit("use-folder-gone-move");
  expect(app.accessibility(action("remote"))).toMatchObject({ role: "button", name: "Move to the main checkout", disabled: false });
  await app.press(action("remote"));
  await app.waitUntil(() => probeCount(app, requested) === 1);
  expect(app.accessibility(action("remote"))?.disabled).toBe(true);
  await expect(app.press(action("remote"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(probeCount(app, requested)).toBe(1);
  expect(app.count("role:dialog[Move session]")).toBe(0);
});

test("a vanished session record no longer starts a move, and an unresolved checkout never opens the local picker", async () => {
  const app = await openUnit("use-folder-gone-move");
  await app.press(action("remote-no-root"));
  expect(app.accessibility(action("remote-no-root"))?.disabled).toBe(false);
  expect(app.count(action("unknown"))).toBe(0);
  expect(app.count(action("no-session"))).toBe(0);
  expect(app.count("role:dialog[Move session]")).toBe(0);
  expect(probeCount(app, requested)).toBe(0);
});
