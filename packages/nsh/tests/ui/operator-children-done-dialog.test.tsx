import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { operatorChildrenDoneDialogState, operatorChildrenDoneDialogStates } from "../../src/ui/operator-children-done-dialog.states";
import interactions from "../../units/operator-children-done-dialog/interactions.json";
import reactDark from "../../units/operator-children-done-dialog/react.dark.layout.json";
import reactLight from "../../units/operator-children-done-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "operator-children-done-dialog";
const single = `${unit}-single`;
const title = "Its sessions are still working";
const description = "A session this one started for its own work is still running.";
const choices = ["finish", "stop", "cancel"] as const;
const references = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", { nodes: (ReferenceNode & { text?: string })[] }>;
const id = (state: string, part: string) => `id:${state}-${part}`;

async function openDialog(stateId: string, colorScheme: "light" | "dark" = "light") {
  const state = operatorChildrenDoneDialogState(stateId);
  const app = await openUnit(unit, { width: state.width, height: state.height, colorScheme }, { state: state.id });
  await app.waitFor(state.question ? `id:${state.id}` : id(state.id, "dismissed"));
  return app;
}

function expectChoice(app: App, choice?: typeof choices[number]) {
  for (const name of choices) expect({ name, count: probeCount(app, name) }).toEqual({ name, count: choice === name ? 1 : 0 });
}

describe("OperatorChildrenDoneDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's heights, fills and texts (${scheme})`, async () => {
      const reference: { nodes: (ReferenceNode & { text?: string })[] } = references[scheme];
      for (const state of operatorChildrenDoneDialogStates) {
        const nodes = reference.nodes.filter(({ testID }) => testID === state.id || testID?.startsWith(`${state.id}-`));
        if (state.id !== single && nodes.length === 0) continue;
        const expected = state.question
          ? [state.id, ...["header", "title", "description", "list", "footer", "finish", "stop", "backdrop"].map((part) => `${state.id}-${part}`)]
          : [`${state.id}-dismissed`];
        for (const testID of expected) expect(nodes.some((node) => node.testID === testID)).toBe(true);
        const app = await openDialog(state.id, scheme);
        expectHeightsAndFills(app, { nodes });
        const texts = app.texts();
        for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
      }
    });
  }

  test("without a pending question there are no actions or answers", async () => {
    const state = `${unit}-closed`;
    const app = await openDialog(state);
    expect(app.count("role:dialog")).toBe(0);
    expect(app.count("role:button")).toBe(0);
    await expect(app.press(id(state, "finish"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expectChoice(app);
  });

  test("the singular question names and describes the dialog and all controls are enabled", async () => {
    const app = await openDialog(single);
    expect(app.accessibility("role:dialog")).toMatchObject({ name: title, description });
    expect(app.accessibility(id(single, "list"))?.role).toBe("list");
    for (const [selector, name] of [[id(single, "finish"), "Let it finish"], [id(single, "stop"), "Stop it"], ["label:Close", "Close"]]) {
      expect(app.accessibility(selector)).toMatchObject({ role: "button", name, disabled: false });
    }
    expect(app.texts()).toContain("Review the patch");
  });

  test("the plural question keeps the supplied order and the displayed count", async () => {
    const state = `${unit}-many`;
    const app = await openDialog(state);
    expect(app.accessibility("role:dialog")?.description).toBe("Sessions this one started for its own work that are still running: 2.");
    expect(app.accessibility(id(state, "finish"))?.name).toBe("Let them finish");
    expect(app.accessibility(id(state, "stop"))?.name).toBe("Stop them");
    expect(app.layout(id(state, "row-0"))?.y).toBeLessThan(app.layout(id(state, "row-1"))?.y ?? 0);
    expect(app.texts().filter((text) => ["Review the patch", "Run the tests"].includes(text))).toEqual(["Review the patch", "Run the tests"]);
    const untitled = await openDialog(`${unit}-untitled`);
    expect(untitled.texts()).toContain("Untitled Session");
  });

  test("the list caps at 160 pt and scrolls to the remaining sessions", async () => {
    const state = `${unit}-overflow`;
    const app = await openDialog(state);
    const list = id(state, "list");
    const first = id(state, "row-0");
    const last = id(state, "row-9");
    expect(app.layout(list)?.height).toBe(160);
    expect(app.layout(first)?.clipped).toBe(false);
    expect(app.layout(last)?.clipped).toBe(true);
    await app.scroll(list, 160);
    expect(app.layout(last)?.clipped).toBe(false);
    expect(app.layout(list)?.height).toBe(160);
  });

  test("narrow, RTL and sheet frames keep the dialog usable", async () => {
    const narrow = `${unit}-narrow`;
    const narrowApp = await openDialog(narrow);
    expect(narrowApp.layout(`id:${narrow}`)?.width).toBe(328);
    expect(narrowApp.layout(id(narrow, "row-0"))?.height).toBe(18);
    expect(narrowApp.layout(id(narrow, "stop"))?.y).toBeLessThan(narrowApp.layout(id(narrow, "finish"))?.y ?? 0);

    const rtl = `${unit}-rtl`;
    const rtlApp = await openDialog(rtl);
    expect(rtlApp.accessibility("role:dialog")?.name).toBe("الجلسات التي بدأتها لا تزال تعمل");
    expect(rtlApp.accessibility(id(rtl, "stop"))?.name).toBe("أوقفها كلها");
    expect(rtlApp.layout(id(rtl, "stop"))?.x).toBeLessThan(rtlApp.layout(id(rtl, "finish"))?.x ?? 0);

    const sheet = `${unit}-sheet`;
    const sheetApp = await openDialog(sheet);
    const popup = sheetApp.layout(`id:${sheet}`);
    expect({ width: popup?.width, bottom: (popup?.y ?? 0) + (popup?.height ?? 0) }).toEqual({ width: 390, bottom: 800 });
    expect(sheetApp.layout(id(sheet, "finish"))?.y).toBe(sheetApp.layout(id(sheet, "stop"))?.y);
  });

  const interactionChoices = new Map<string, typeof choices[number]>([
    [`${unit}-press-finish`, "finish"],
    [`${unit}-press-stop`, "stop"],
    [`${unit}-escape`, "cancel"],
    [`${unit}-enter`, "finish"],
    [`${unit}-keyboard-stop`, "stop"],
    [`${unit}-keyboard-close`, "cancel"],
    [`${unit}-tab-wrap`, "finish"],
  ]);

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openDialog(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("hover" in step) await expectHoverFill(app, references.light, step.hover);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const choice = interactionChoices.get(interaction.id);
      if (choice) await app.waitFor(`id:${interaction.from}`, { state: "gone" });
      else expect(app.count(`id:${interaction.from}`)).toBe(1);
      expectChoice(app, choice);
    });
  }

  test("pressing the cross or outside the popup cancels exactly once", async () => {
    const close = await openDialog(single);
    await close.press("label:Close");
    await close.waitFor(`id:${single}`, { state: "gone" });
    expectChoice(close, "cancel");

    const backdrop = await openDialog(single);
    await backdrop.press(id(single, "backdrop"), { position: { x: 8, y: 8 } });
    await backdrop.waitFor(`id:${single}`, { state: "gone" });
    expectChoice(backdrop, "cancel");
  });
});
