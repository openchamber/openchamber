import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { takeOverWorktreeItemStates as states, triggerID } from "../../src/ui/take-over-worktree-item.states";
import interactions from "../../units/take-over-worktree-item/interactions.json";
import reactDark from "../../units/take-over-worktree-item/react.dark.layout.json";
import reactLight from "../../units/take-over-worktree-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "take-over-worktree-item";
const row = (name: string) => `${unit}-${name}`;
const fill = (app: App, id: string) => app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
const error = "Impossible de reprendre la session";
const call = ({ id, sessions, count }: typeof states[number]) =>
  `take-over:${id}:${sessions.slice(0, count).map((session) => session.id).join(",")}`;
const label = (count: number) => count === 1
  ? "Prendre la main sur la session de l'agent"
  : `Prendre la main sur les sessions de l'agent (${count})`;
const closed = (app: App) => app.waitUntil(() => !app.shows(`id:${row("one")}`));

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(`id:${row("one")}`);
  return app;
}

describe("TakeOverWorktreeItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the same rows, heights, fills and labels as React in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const { id, count, disabled } of states) {
        const frame = `${id}-frame`;
        const expectedFrame = react.nodes.find((node: { testID: string | null }) => node.testID === frame);
        expect(expectedFrame).toBeDefined();
        expectReactBox({ id: frame, height: app.layout(`id:${frame}`)?.height }, { id: frame, height: expectedFrame?.bounds.height });
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (count === 0) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: fill(app, id) }, { id, fill: expected?.background });
        expect(app.texts()).toContain(label(count));
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "menuitem", name: label(count) });
        expect(Boolean(app.accessibility(`id:${id}`)?.disabled)).toBe(Boolean(disabled));
      }
      expect(app.accessibility(`id:${triggerID}`)).toMatchObject({ role: "button", name: "Prendre la main", expanded: true });
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });

    for (const { id, steps } of interactions) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openFixture(scheme);
        for (const step of steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
          if ("key" in step && step.key) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key === " " ? "space" : step.key.toLowerCase());
        }
        if (id.endsWith("-hover") || id.endsWith("-highlight")) {
          const target = row(id.endsWith("-hover") ? "many" : "narrow");
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          expect(expected).toBeDefined();
          expectReactBox({ id: target, hover: fill(app, target) }, { id: target, hover: expected?.states.hover.background });
          expect(fill(app, row("disabled"))).toBeNull();
        } else {
          await closed(app);
          expect(app.accessibility(`id:${triggerID}`)?.expanded ?? false).toBe(false);
        }
        const chosen = id.endsWith("-activate") ? row("many") : id.endsWith("-space") ? row("one") : null;
        const state = states.find((candidate) => candidate.id === chosen);
        expect(app.storage()[PROBE_KEY] ?? "").toBe(state ? call(state) : "");
      });
    }
  }

  for (const state of states.filter(({ count, disabled }) => count > 0 && !disabled)) {
    test(`${state.id} passes exactly its eligible sessions once`, async () => {
      const app = await openFixture();
      await app.press(`id:${state.id}`);
      await closed(app);
      expect(probeCount(app, call(state))).toBe(1);
      expect(app.storage()[PROBE_KEY]).toBe(call(state));
      if (state.failed) await app.waitFor(`text:${error}`);
      expect(app.texts().filter((text) => text === error)).toHaveLength(state.failed ? 1 : 0);
    });
  }

  test("a disabled menu item keeps the menu open and passes no sessions", async () => {
    const app = await openFixture();
    await expect(app.press(`id:${row("disabled")}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.shows(`id:${row("one")}`)).toBe(true);
    expect(app.storage()[PROBE_KEY] ?? "").toBe("");
  });
});
