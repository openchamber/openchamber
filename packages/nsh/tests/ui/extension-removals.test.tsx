import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { extensionRemovalsStates } from "../../src/ui/extension-removals.states";
import interactions from "../../units/extension-removals/interactions.json";
import reactDark from "../../units/extension-removals/react.dark.layout.json";
import reactLight from "../../units/extension-removals/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const ready = "extension-removals-ready";
const busy = "extension-removals-busy";
const pending = "extension-removals-pending";
const failure = "extension-removals-failure";
const error = "id:extension-removals-error";

async function openRemovals(scheme: "light" | "dark" = "light") {
  const app = await openUnit("extension-removals", { colorScheme: scheme });
  await app.waitFor("id:extension-removals-rtl-review-keep");
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find(({ id }) => id === `extension-removals-${scenario}`);
  if (!interaction) throw new Error(`Unknown removal interaction: ${scenario}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("ExtensionRemovals", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames, rows and controls match React's height and fill, ${scheme}`, async () => {
      const app = await openRemovals(scheme);
      for (const { id, props } of extensionRemovalsStates) {
        const ids = [`${id}-frame`];
        if (props.enabled && props.removals?.length) {
          ids.push(id, `${id}-description`);
          for (const removal of props.removals) {
            const row = `${id}-${removal.id}`;
            ids.push(row, `${row}-keep`, `${row}-remove`);
          }
        } else {
          expect(app.count(`id:${id}`)).toBe(0);
          expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(false);
        }

        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string }) => node.testID === testID);
          const actual = app.layout(`id:${testID}`);
          if (!actual && expected?.bounds.height === 0) continue;
          expect({ testID, reference: Boolean(expected), native: Boolean(actual) }).toEqual({ testID, reference: true, native: true });
          const wraps = Boolean(props.enabled && props.removals?.length) && [id, `${id}-frame`, `${id}-description`].includes(testID);
          const reactText = react.nodes.find((node: { testID: string }) => node.testID === `${id}-description`)?.bounds.height;
          const around = (height: number | undefined, text: number | undefined) => wraps ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
          expectReactBox({ id: testID, height: around(actual?.height, app.layout(`id:${id}-description`)?.height) }, {
            id: testID, height: around(expected.bounds.height, reactText),
          });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: expected.background,
          });
        }
      }
    });

    test(`both actions take React's hover fill, ${scheme}`, async () => {
      const app = await openRemovals(scheme);
      for (const action of ["keep", "remove"]) {
        const testID = `${ready}-calendar-${action}`;
        const expected = react.nodes.find((node: { testID: string }) => node.testID === testID);
        expect(expected?.states.hover.background).toBeTruthy();
        await app.hover(`id:${testID}`);
        expectReactBox({ id: testID, hover: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
          id: testID, hover: expected.states.hover.background,
        });
      }
    });
  }

  test("shows React's translated title, helper, names and action labels", async () => {
    const app = await openRemovals();
    const expected: string[] = reactLight.nodes.flatMap((node: { text: string | null }) => node.text ? [node.text] : []);
    expect(expected).toContain("Extensions retirées sur une autre machine");
    expect(expected).toContain("Diagnostics et historique de synchronisation des extensions");
    for (const text of expected) expect(app.texts()).toContain(text);
  });

  test("every rendered action is a named button with its current disabled state", async () => {
    const app = await openRemovals();
    for (const { id, props } of extensionRemovalsStates) {
      if (!props.enabled) continue;
      for (const removal of props.removals ?? []) {
        const row = `id:${id}-${removal.id}`;
        expect(app.accessibility(`${row}-keep`)).toMatchObject({ role: "button", name: "Garder", disabled: props.busy === true });
        expect(app.accessibility(`${row}-remove`)).toMatchObject({ role: "button", name: "Retirer", disabled: props.busy === true });
      }
    }
    expect(app.layout("id:extension-removals-rtl-review-keep")?.x ?? 0)
      .toBeGreaterThan(app.layout("id:extension-removals-rtl-review-remove")?.x ?? 0);
  });

  test("the long extension name leaves both actions inside the narrow frame", async () => {
    const app = await openRemovals();
    const frame = app.layout("id:extension-removals-narrow-frame");
    const keep = app.layout("id:extension-removals-narrow-diagnostics-keep");
    const remove = app.layout("id:extension-removals-narrow-diagnostics-remove");
    if (!frame || !keep || !remove) throw new Error("Narrow frame or actions are missing");
    expect(keep.x).toBeGreaterThanOrEqual(frame.x);
    expect(remove.x).toBeGreaterThanOrEqual(keep.x + keep.width);
    expect(remove.x + remove.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  });

  for (const { scenario, action, extension } of [
    { scenario: "kept", action: "keep", extension: "calendar" },
    { scenario: "removed", action: "remove", extension: "git" },
    { scenario: "kept-with-enter", action: "keep", extension: "calendar" },
    { scenario: "removed-with-space", action: "remove", extension: "calendar" },
  ]) {
    test(`${scenario} sends the selected extension ID once and reloads the list`, async () => {
      const app = await openRemovals();
      await play(app, scenario);
      await app.waitFor(`id:${ready}-${extension}`, { state: "gone" });
      expect(probeCount(app, `${ready}:${action}:${extension}`)).toBe(1);
      expect(probeCount(app, `${ready}:reload`)).toBe(1);
      expect(app.count(`id:${ready}-${extension === "calendar" ? "git" : "calendar"}`)).toBe(1);
      expect(app.count(error)).toBe(0);
    });
  }

  for (const action of ["keep", "remove"]) {
    test(`Tab puts keyboard focus on ${action} before activation`, async () => {
      const app = await openRemovals();
      await play(app, `focus-${action}`);
      expect(probeCount(app, `${ready}:reload`)).toBe(0);
      await app.keyboard.press("enter");
      await app.waitFor(`id:${ready}-calendar`, { state: "gone" });
      expect(probeCount(app, `${ready}:${action}:calendar`)).toBe(1);
    });
  }

  test("removing the last row hides the group", async () => {
    const app = await openRemovals();
    await play(app, "cleared");
    await app.waitFor("id:extension-removals-rtl", { state: "gone" });
    expect(probeCount(app, "extension-removals-rtl:remove:review")).toBe(1);
    expect(probeCount(app, "extension-removals-rtl:reload")).toBe(1);
  });

  test("a pending choice disables both actions on every row until it settles", async () => {
    const app = await openRemovals();
    await play(app, "action-pending");
    expect(probeCount(app, `${pending}:keep:export`)).toBe(1);
    expect(probeCount(app, `${pending}:reload`)).toBe(0);
    for (const [id, extensions] of [[pending, ["export", "outline"]], [busy, ["notes", "search"]]] as const) {
      for (const extension of extensions) {
        for (const action of ["keep", "remove"]) {
          const selector = `id:${id}-${extension}-${action}`;
          expect(app.accessibility(selector)?.disabled).toBe(true);
          await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${id}:${action}:${extension}`)).toBe(id === pending && extension === "export" && action === "keep" ? 1 : 0);
        }
      }
    }
  });

  for (const [scenario, action] of [["remove-error", "remove"], ["keep-error-skips-disabled", "keep"]] as const) {
    test(`${scenario} reports the failure and leaves the row available to retry`, async () => {
      const app = await openRemovals();
      await play(app, scenario);
      expect(probeCount(app, `${failure}:${action}:preview`)).toBe(1);
      expect(probeCount(app, `${failure}:reload`)).toBe(1);
      expect(app.enabled(`id:${failure}-preview-keep`)).toBe(true);
      expect(app.enabled(`id:${failure}-preview-remove`)).toBe(true);
      expect(app.accessibility(`${error}-action`)).toMatchObject({ role: "button", name: "Copy" });
      expect(app.accessibility(`${error}-close`)).toMatchObject({ role: "button", name: "Fermer" });
      expect(app.texts()).toContain("L'extension n'a pas pu être modifiée. Réessayez.");
      await app.waitFor(error, { state: "gone", timeout: 6000 });
    });
  }
});
