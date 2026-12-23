import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { planConflictDialogStates } from "../../src/ui/plan-conflict-dialog.states";
import interactions from "../../units/plan-conflict-dialog/interactions.json";
import reactDark from "../../units/plan-conflict-dialog/react.dark.layout.json";
import reactLight from "../../units/plan-conflict-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "plan-conflict-dialog";
const id = (part: string, state = unit) => `id:${state}-${part}`;
const view = (state: string) => `id:${state}`;

function part(app: App) {
  return app.texts().find((text) => text.startsWith("Part "));
}

async function rejectsDisabled(app: App, selector: string) {
  expect(app.enabled(selector)).toBe(false);
  await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

describe("PlanConflictDialog", () => {
  const base = planConflictDialogStates[0];
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog's tagged parts have React's heights and fills (${scheme})`, async () => {
      const app = await openUnit(base.id, { colorScheme: scheme });
      await app.waitFor(id("part"));
      for (const part of [base.id, `${base.id}-local`, `${base.id}-remote`]) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === part)).toBe(true);
      }
      for (const node of react.nodes) {
        const selector = view(node.testID);
        expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts and names each control", async () => {
    const app = await openUnit(unit);
    await app.waitFor(id("part"));
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text && node.testID !== `${unit}-close`) expect(texts).toContain(node.text);
    }
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Release plan changed on two machines");
    expect(dialog?.description).toBe("Pick which version of each changed part to keep. Nothing is saved until you press Resolve.");
    for (const [control, label] of [
      ["local", "This machine Ship on Friday"],
      ["remote", "Other machine Ship on Monday"],
      ["both", "Keep both"],
      ["previous", "Previous"],
      ["next", "Next"],
      ["cancel", "Cancel"],
      ["resolve", "Resolve"],
      ["close", "Close"],
    ]) {
      expect(app.accessibility(id(control))).toMatchObject({ role: "button", name: label });
    }
    expect(app.accessibility(id("local"))?.pressed).toBe("false");
    expect(app.accessibility(id("remote"))?.pressed).toBe("false");
  });

  test("distinguishes pending, gone and a ready plan with no conflicting parts", async () => {
    for (const kind of ["loading", "gone", "clean"]) {
      const state = `${unit}-${kind}`;
      const app = await openUnit(state);
      await app.waitFor(id(kind === "clean" ? "resolve" : kind, state));
      expect(app.shows(id("part", state))).toBe(false);
      if (kind === "clean") {
        await app.waitUntil(() => app.enabled(id("resolve", state)));
        await app.press(id("resolve", state));
        expect(probeCount(app, `${state}:resolve`)).toBe(1);
        expect(JSON.parse(app.storage()[`${state}:payload`])[3]).toBe("Unchanged");
      } else {
        await rejectsDisabled(app, id("resolve", state));
        expect(probeCount(app, `${state}:resolve`)).toBe(0);
      }
    }
  });

  test("navigation is bounded and neither navigating nor choosing writes to storage", async () => {
    const app = await openUnit(unit);
    await app.waitFor(id("part"));
    await rejectsDisabled(app, id("previous"));
    await rejectsDisabled(app, id("resolve"));
    await app.press(id("next"));
    expect(part(app)).toBe("Part 2 of 2");
    await rejectsDisabled(app, id("next"));
    await app.press(id("remote"));
    expect(app.accessibility(id("remote"))?.pressed).toBe("true");
    await rejectsDisabled(app, id("resolve"));
    await app.press(id("previous"));
    expect(part(app)).toBe("Part 1 of 2");
    await app.press(id("local"));
    expect(part(app)).toBe("Part 2 of 2");
    expect(app.accessibility(id("remote"))?.pressed).toBe("true");
    expect(app.enabled(id("resolve"))).toBe(true);
    expect(probeCount(app, `${unit}:resolve`)).toBe(0);
  });

  test("dismissing discards choices before opening the same plan again", async () => {
    const app = await openUnit(unit);
    await app.waitFor(id("part"));
    await app.press(id("local"));
    await app.press(id("cancel"));
    await app.press(id("open"));
    await app.waitFor(id("part"));
    expect(part(app)).toBe("Part 1 of 2");
    expect(app.accessibility(id("local"))?.pressed).toBe("false");
    await rejectsDisabled(app, id("resolve"));
    expect(probeCount(app, `${unit}:close`)).toBe(1);
    await app.press(id("backdrop"), { position: { x: 4, y: 4 } });
    expect(probeCount(app, `${unit}:close`)).toBe(2);
  });

  test("the narrow view stacks alternatives and the Arabic view mirrors them", async () => {
    const narrow = `${unit}-narrow`;
    const app = await openUnit(narrow, { width: 390 });
    await app.waitFor(id("part", narrow));
    expect(app.layout(view(narrow))?.width).toBe(358);
    expect((app.layout(id("remote", narrow))?.y ?? 0) > (app.layout(id("local", narrow))?.y ?? 0)).toBe(true);
    const rtl = `${unit}-rtl`;
    const arabic = await openUnit(rtl);
    await arabic.waitFor(id("part", rtl));
    expect((arabic.layout(id("local", rtl))?.x ?? 0) > (arabic.layout(id("remote", rtl))?.x ?? 0)).toBe(true);
    expect(arabic.layout(id("remote-preview", rtl))?.height).toBe(160);
    expect(arabic.accessibility(id("close", rtl))?.name).not.toBe("Close");
  });

  test("a save that settles after reopening cannot dismiss the new dialog", async () => {
    const state = `${unit}-reopen-during-save`;
    const app = await openUnit(state);
    await app.waitFor(id("local", state));
    await app.press(id("local", state));
    await app.press(id("resolve", state));
    expect(probeCount(app, `${state}:resolve`)).toBe(1);
    await app.press(id("cancel", state));
    await app.press(id("open", state));
    await app.waitUntil(() => probeCount(app, `${state}:settled`) === 1);
    await app.waitFor(id("local", state));
    expect(app.shows(view(state))).toBe(true);
    expect(probeCount(app, `${state}:close`)).toBe(1);
    expect(app.accessibility(id("local", state))?.pressed).toBe("false");
    await rejectsDisabled(app, id("resolve", state));
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const state = interaction.from;
      const app = await openUnit(state);
      let originalFill: string | null | undefined;
      for (const step of interaction.steps) {
        if ("waitFor" in step && step.waitFor) await app.waitFor(view(step.waitFor));
        if ("press" in step && step.press) await app.press(view(step.press));
        if ("hover" in step && step.hover) {
          originalFill = app.viewStyle(view(step.hover))?.backgroundColor;
          await app.hover(view(step.hover));
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      switch (interaction.id) {
        case `${unit}-opened`:
          expect(app.shows(view(state))).toBe(true);
          break;
        case `${unit}-hover`:
          expect(app.viewStyle(id("local"))?.backgroundColor).not.toBe(originalFill);
          break;
        case `${unit}-local-selected`:
        case `${unit}-keyboard-choice`:
          expect(app.accessibility(id("local", state))?.pressed).toBe("true");
          break;
        case `${unit}-remote-selected`:
          expect(app.accessibility(id("remote", state))?.pressed).toBe("true");
          break;
        case `${unit}-both-selected`:
          expect(app.enabled(id("resolve", state))).toBe(true);
          // React gives the chosen button the same variant as Resolve.
          expectReactBox({ id: id("both", state), fill: app.viewStyle(id("both", state))?.backgroundColor ?? null }, {
            id: id("both", state), fill: reactLight.nodes.find((node) => node.testID === `${unit}-resolve`)?.background,
          });
          break;
        case `${unit}-next-part`:
          expect(part(app)).toBe("Part 2 of 2");
          break;
        case `${unit}-escaped`:
        case `${unit}-cancelled`:
        case `${unit}-closed-by-cross`:
          expect(app.shows(view(state))).toBe(false);
          expect(probeCount(app, `${state}:close`)).toBe(1);
          break;
        case `${unit}-saving`:
          await rejectsDisabled(app, id("resolve", state));
          expect(app.enabled(id("cancel", state))).toBe(true);
          expect(probeCount(app, `${state}:resolve`)).toBe(1);
          expect(probeCount(app, `${state}:close`)).toBe(0);
          break;
        case `${unit}-saved`:
          expect(app.texts()).toContain("Plan saved");
          expect(probeCount(app, `${state}:resolve`)).toBe(1);
          expect(probeCount(app, `${state}:close`)).toBe(1);
          expect(JSON.parse(app.storage()[`${state}:payload`])).toEqual([
            "release-plan", "plan-token", "Release plan\nShip on Friday\nNotify support",
            "Release plan\nShip on Friday\nNotify support\nNotify customers",
          ]);
          break;
        case `${unit}-save-changed`:
        case `${unit}-save-failed`:
          expect(app.texts()).toContain(state.endsWith("-changed")
            ? "The plan changed meanwhile. Open it again."
            : "The plan could not be saved. Try again.");
          expect(probeCount(app, `${state}:resolve`)).toBe(1);
          expect(probeCount(app, `${state}:close`)).toBe(0);
          expect(app.enabled(id("resolve", state))).toBe(true);
          expect(app.accessibility(id("remote", state))?.pressed).toBe("true");
          break;
      }
    });
  }
});
