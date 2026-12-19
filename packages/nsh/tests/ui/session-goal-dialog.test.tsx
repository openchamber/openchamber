import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { goalFixtureDirectory, goalNearLimit, sessionGoalDialogState } from "../../src/ui/session-goal-dialog.states";
import interactions from "../../units/session-goal-dialog/interactions.json";
import reactDark from "../../units/session-goal-dialog/react.dark.layout.json";
import reactLight from "../../units/session-goal-dialog/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-goal-dialog";
const active = `${unit}-active`;
const selector = (id: string) => `id:${id}`;
const openState = (id = unit) => openUnit(id, { width: sessionGoalDialogState(id).width });
const keyboardKeys = new Map([["Tab", "tab"], ["Escape", "escape"], ["Enter", "return"], ["Space", "space"]]);
const outcomes = new Map(Object.entries({
  "open-from-closed": (app, from) => {
    expect(app.value(selector(`${from}-objective-field`))).toBe("Ship it");
    expect(probeCount(app, `${from}:open`)).toBe(1);
  },
  "budget-stepped": (app, from) => {
    expect(app.value(selector(`${from}-amount-field`))).toBe("200000");
    expect(app.accessibility(selector(`${from}-budget`))?.pressed).toBe("true");
  },
  "checkbox-toggled": (app, from) => {
    expect(app.accessibility(selector(`${from}-checkbox`))?.checked).toBe("true");
  },
  "keyboard-budget": (app, from) => {
    expect(app.accessibility(selector(`${from}-budget`))?.pressed).toBe("true");
    expect(app.value(selector(`${from}-amount-field`))).toBe("200000");
  },
  "space-budget": (app, from) => {
    expect(app.accessibility(selector(`${from}-budget`))?.pressed).toBe("false");
    expect(app.count(selector(`${from}-amount-field`))).toBe(0);
  },
  created: (app, from) => {
    expect(probeCount(app, `${from}:save`)).toBe(1);
    expect(probeCount(app, `${from}:save:${from}:${goalFixtureDirectory}:Verify the release:null:`)).toBe(1);
    expect(probeCount(app, `${from}:close`)).toBe(1);
  },
  edited: (app, from) => {
    expect(probeCount(app, `${from}:save`)).toBe(1);
    expect(probeCount(app, `${from}:save:${from}:${goalFixtureDirectory}:Ship it:250000:goal-1`)).toBe(1);
    expect(probeCount(app, `${from}:close`)).toBe(1);
  },
  removed: (app, from) => {
    expect(probeCount(app, `${from}:clear`)).toBe(1);
    expect(probeCount(app, `${from}:clear:${from}:${goalFixtureDirectory}`)).toBe(1);
    expect(probeCount(app, `${from}:close`)).toBe(1);
  },
  cancelled: expectDismissed,
  escaped: expectDismissed,
  "mobile-dismissed": expectDismissed,
  "mobile-budget": (app, from) => {
    expect(app.count(selector(`${from}-amount-field`))).toBe(0);
    expect(app.texts()).toContain("250000");
    expect(app.accessibility(selector("panel-close"))).toMatchObject({ role: "button", name: "Close" });
  },
  "waiting-for-save": (app, from) => {
    expect(probeCount(app, `${from}:save`)).toBe(1);
    expect(probeCount(app, `${from}:close`)).toBe(0);
    for (const part of ["clear", "cancel", "save"]) {
      expect(app.accessibility(selector(`${from}-${part}`))?.disabled).toBe(true);
    }
  },
  "save-failed": (app, from) => {
    expect(probeCount(app, `${from}:save`)).toBe(1);
    expect(probeCount(app, `${from}:close`)).toBe(0);
    expect(app.accessibility(selector(`${from}-save`))?.disabled).toBe(false);
    expect(app.texts()).toContain("Goal update failed");
  },
  "live-usage": (app, from) => {
    expect(app.value(selector(`${from}-objective-field`))).toBe("Ship it");
    expect(app.texts()).toContain("400 tokens · 4 continuations");
  },
  "goal-replaced": (app, from) => {
    expect(app.value(selector(`${from}-objective-field`))).toBe("Their goal");
    expect(app.enabled(selector(`${from}-save`))).toBe(false);
  },
  "file-arrived": (app, from) => {
    expect(app.value(selector(`${from}-objective-field`))).toBe("The objective has arrived.");
    expect(app.enabled(selector(`${from}-save`))).toBe(false);
  },
} satisfies Record<string, (app: App, from: string) => void>));

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

type Step = { press?: string; hover?: string; key?: string; type?: string; text?: string; waitFor?: string };

function expectDismissed(app: App, from: string) {
  expect(probeCount(app, `${from}:close`)).toBe(1);
  expect(probeCount(app, `${from}:save`)).toBe(0);
  expect(probeCount(app, `${from}:clear`)).toBe(0);
  expect(app.count("role:dialog")).toBe(0);
}

describe("SessionGoalDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      for (const id of [unit, `${unit}-objective-field`, `${unit}-save`]) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
        expect(app.layout(selector(id))).not.toBeNull();
      }
      for (const node of nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        const target = selector(node.testID);
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openState();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      const steps: Step[] = interaction.steps;
      for (const step of steps) {
        if (step.press !== undefined) await app.press(selector(step.press));
        if (step.hover !== undefined) await app.hover(selector(step.hover));
        if (step.key !== undefined) await app.keyboard.press(keyboardKeys.get(step.key) ?? step.key);
        if (step.type !== undefined && step.text !== undefined) await app.type(selector(step.type), step.text);
        if (step.waitFor !== undefined) await app.waitFor(selector(step.waitFor));
      }
      const check = outcomes.get(interaction.id.slice(unit.length + 1));
      if (!check) throw new Error(`Missing outcome for ${interaction.id}`);
      check(app, interaction.from);
    });
  }

  test("closed stays unmounted while usage streams and shows the latest numbers when opened", async () => {
    const id = `${unit}-closed`;
    const app = await openState(id);
    const before = app.workCounts().textMeasures;
    await app.host.send("goal-dialog:usage");
    await app.host.send("goal-dialog:usage");
    await app.host.send("goal-dialog:usage");
    expect(app.workCounts().textMeasures).toBe(before);
    expect(app.count("role:dialog")).toBe(0);
    await app.press(selector(`${id}-open`));
    expect(app.texts()).toContain("600 tokens · 6 continuations");
  });

  test("an open dialog follows goal usage without losing an edited objective", async () => {
    const app = await openState(active);
    const field = selector(`${active}-objective-field`);
    expect(app.texts()).toContain("300 tokens · 3 continuations");
    await app.type(field, " today");
    await app.host.send("goal-dialog:usage");
    expect(app.texts()).toContain("400 tokens · 4 continuations");
    expect(app.value(field)).toBe("Ship it today");
  });

  test("a replacement goal resets the form", async () => {
    const app = await openState(active);
    const field = selector(`${active}-objective-field`);
    expect(app.value(field)).toBe("Ship it");
    await app.host.send("goal-dialog:replace");
    expect(app.value(field)).toBe("Their goal");
    expect(app.accessibility(selector(`${active}-save`))?.disabled).toBe(true);
  });

  test("an earlier goal's completion leaves a replacement goal open and usable", async () => {
    const id = `${unit}-pending`;
    const app = await openState(id);
    await app.press(selector(`${id}-checkbox`));
    await app.press(selector(`${id}-save`));
    await app.host.send("goal-dialog:replace");
    expect(app.value(selector(`${id}-objective-field`))).toBe("Their goal");
    await app.host.send("goal-dialog:finish");
    await app.waitUntil(() => app.enabled(selector(`${id}-cancel`)));
    expect(probeCount(app, `${id}:close`)).toBe(0);
    expect(app.value(selector(`${id}-objective-field`))).toBe("Their goal");
  });

  test("file-backed objectives fill an empty draft when they arrive", async () => {
    const id = `${unit}-file-loading`;
    const first = await openState(id);
    const field = selector(`${id}-objective-field`);
    expect(first.value(field)).toBe("");
    await first.host.send("goal-dialog:file");
    expect(first.value(field)).toBe("The objective has arrived.");
    expect(first.accessibility(selector(`${id}-save`))?.disabled).toBe(true);

    const second = await openState(id);
    await second.type(field, "My pending edit");
    await second.host.send("goal-dialog:file");
    expect(second.value(field)).toBe("My pending edit");
  });

  test("pasting past the limit keeps the existing objective and the text that fits", async () => {
    const id = `${unit}-near-limit`;
    const field = selector(`${id}-objective-field`);
    const app = await openState(id);
    if (!headless(app)) {
      await app.keyboard.press("mod+a");
      await app.keyboard.press("right");
      await app.keyboard.press("left");
      await app.paste(field, { text: "12345" });
      expect(app.value(field)).toBe(`${goalNearLimit.slice(0, -1)}12d`);
    } else {
      await app.paste(field, { text: "12345" });
      expect(app.value(field)).toBe(`${goalNearLimit}12`);
    }
    expect(app.texts()).toContain("5000/5000");
  });

  test("empty, whitespace-only and unavailable objectives cannot start a goal", async () => {
    const app = await openState();
    const save = selector(`${unit}-save`);
    await expect(app.press(save)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.type(selector(`${unit}-objective-field`), "   ");
    await expect(app.press(save)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${unit}:save`)).toBe(0);

    const id = `${unit}-unavailable`;
    const unavailable = await openState(id);
    await unavailable.type(selector(`${id}-objective-field`), "Verify it");
    await expect(unavailable.press(selector(`${id}-save`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(unavailable, `${id}:save`)).toBe(0);
  });

  test("a pending save ignores further action button presses", async () => {
    const id = `${unit}-pending`;
    const app = await openState(id);
    await app.press(selector(`${id}-checkbox`));
    await app.press(selector(`${id}-save`));
    for (const part of ["save", "clear", "cancel"]) {
      await expect(app.press(selector(`${id}-${part}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, `${id}:save`)).toBe(1);
    expect(probeCount(app, `${id}:clear`)).toBe(0);
    expect(probeCount(app, `${id}:close`)).toBe(0);
  });

  test("the minimum budget disables decrement without enabling save", async () => {
    const id = `${unit}-paused`;
    const app = await openState(id);
    await expect(app.press(selector(`${id}-amount-decrease`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.value(selector(`${id}-amount-field`))).toBe("1000");
    expect(app.accessibility(selector(`${id}-save`))?.disabled).toBe(true);
  });

  test("labels the goal controls and places initial desktop focus in the objective", async () => {
    const app = await openState(active);
    expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Session Goal" });
    expect(app.accessibility(selector(`${active}-title`))).toMatchObject({ role: "header", name: "Session Goal" });
    expect(app.accessibility(selector(`${active}-objective-field`))?.name).toBe("Describe the end state the agent should reach and verify…");
    expect(app.accessibility(selector(`${active}-counter`))?.name).toBe("Goal objective length limit");
    expect(app.accessibility(selector(`${active}-objective-resize`))?.role).toBe("adjustable");
    expect(app.accessibility(selector(`${active}-objective-resize`))?.name).toBe("Resize textarea");
    expect(app.accessibility(selector(`${active}-budget`))).toMatchObject({ role: "button", name: "Token budget", pressed: "false" });
    expect(app.accessibility(selector(`${active}-checkbox`))).toMatchObject({ role: "checkbox", name: "Token budget" });
    expect(app.accessibility(selector(`${active}-clear`))).toMatchObject({ role: "button", name: "Remove goal" });
    expect(app.accessibility(selector(`${active}-cancel`))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(selector(`${active}-save`))).toMatchObject({ role: "button", name: "Save goal", disabled: true });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button" });
    await app.keyboard.press("x");
    expect(app.value(selector(`${active}-objective-field`))).toBe("Ship itx");
    await app.press(selector(`${active}-checkbox`));
    expect(app.accessibility(selector(`${active}-amount-decrease`))).toMatchObject({ role: "button", name: "Decrease value" });
    expect(app.accessibility(selector(`${active}-amount-increase`))).toMatchObject({ role: "button", name: "Increase value" });
    expect(app.accessibility(selector(`${active}-amount-field`))?.name).toBe("Token budget");
  });

  test("the desktop close button and backdrop each dismiss once", async () => {
    const app = await openState();
    await app.press("label:Close");
    expectDismissed(app, unit);
    await app.press(selector(`${unit}-open`));
    await app.press(selector(`${unit}-backdrop`), { position: { x: 8, y: 8 } });
    expect(probeCount(app, `${unit}:close`)).toBe(2);
  });

  test("a completed goal shows read-only text and only the remove and cancel actions", async () => {
    const id = `${unit}-complete`;
    const app = await openState(id);
    expect(app.texts()).toContain("Verify the release.\nPublish the results.");
    expect(app.count(selector(`${id}-objective-field`))).toBe(0);
    expect(app.count(selector(`${id}-budget`))).toBe(0);
    expect(app.count(selector(`${id}-save`))).toBe(0);
    expect(app.accessibility(selector(`${id}-clear`))?.disabled).toBe(false);
    expect(app.accessibility(selector(`${id}-cancel`))?.disabled).toBe(false);
  });
});
