import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { longHub, sessionRowMarksStates } from "../../src/ui/session-row-marks.states";
import interactions from "../../units/session-row-marks/interactions.json";
import reactDark from "../../units/session-row-marks/react.dark.layout.json";
import reactLight from "../../units/session-row-marks/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "session-row-marks";
const mark = (name: string) => `id:${unit}-${name}`;
const permission = "Permission required. Opens the session that asks";
const question = "Pending question. Opens the session that asks";
const pending = `${unit}-pending-open`;
const translatedFolder = "لم يعد المجلد موجودًا";

type Reference = Parameters<typeof expectReferenceBoxes>[1];
type LayoutReference = { nodes: (Reference["nodes"][number] & { text?: string })[] };

function expectedMarks(state: (typeof sessionRowMarksStates)[number]): readonly string[] {
  if (state.mark === "pending") return [
    ...(state.hasPermission ? [`${state.id}-permission`] : []),
    ...(state.hasForm ? [`${state.id}-form`] : []),
  ];
  if (state.mark === "folder" && state.presence !== "missing") return [];
  return [state.id];
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("Session row marks", () => {
  const references: readonly (readonly ["light" | "dark", LayoutReference])[] = [["light", reactLight], ["dark", reactDark]];
  for (const [scheme, reference] of references) {
    test(`all render branches match React's heights, fills, opacity and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of sessionRowMarksStates) {
        const expected = [`${state.id}-frame`, ...expectedMarks(state)];
        for (const id of expected) {
          expect(reference.nodes.filter((node) => node.testID === id)).toHaveLength(1);
          expect(app.count(`id:${id}`)).toBe(1);
        }
        if (state.mark === "folder" && state.presence !== "missing") {
          expect(app.count(`id:${state.id}`)).toBe(0);
        }
        if (state.mark === "pending") {
          expect(app.count(`id:${state.id}-permission`)).toBe(state.hasPermission ? 1 : 0);
          expect(app.count(`id:${state.id}-form`)).toBe(state.hasForm ? 1 : 0);
        }
      }
      expectReferenceBoxes(app, reference);
      for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("only actionable requests are named buttons; a missing folder is a named image", async () => {
    const app = await openUnit(unit);
    for (const [name, label] of [
      ["pending-open-permission", permission], ["pending-permission-open-permission", permission],
      ["pending-open-form", question], ["pending-form-open-form", question],
    ]) {
      expect(app.accessibility(mark(name))).toMatchObject({ role: "button", name: label });
      expect(app.enabled(mark(name))).toBe(true);
    }
    expect(app.accessibility(mark("pending-permission-permission"))?.role).not.toBe("button");
    expect(app.accessibility(mark("pending-form-form"))?.role).not.toBe("button");
    expect(app.accessibility(mark("folder-local"))).toMatchObject({ role: "image", name: "Folder no longer exists" });
    expect(app.accessibility(mark("folder-machine"))?.name).toBe("Folder no longer exists on Studio");
    expect(app.accessibility(mark("folder-machine-fallback"))?.name).toBe("Folder no longer exists on Machine");
  });

  for (const interaction of interactions) {
    const id = interaction.id.slice(unit.length + 1);
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      if (id === "translated-hover") {
        await app.waitUntil(() => app.accessibility(mark("folder-rtl"))?.name === translatedFolder);
      }
      await play(app, interaction.steps);

      if (id === "hub-hover") {
        expect(app.texts()).toContain(`Started from ${longHub}. Its answers go to an agent there.`);
      } else if (id === "translated-hover") {
        expect(app.texts()).toContain(translatedFolder);
      } else if (id === "dismiss-hint") {
        await app.waitUntil(() => !app.shows(mark("pending-open-permission-tooltip")));
      } else if (id === "passive-row-press") {
        expect(probeCount(app, `${unit}-pending-passive-rtl-row`)).toBe(1);
        expect(probeCount(app, `${unit}-pending-passive-rtl-open-permission`)).toBe(0);
      } else if (id.endsWith("-open")) {
        const kind = id.startsWith("permission") ? "permission" : "form";
        expect(probeCount(app, `${pending}-open-permission`)).toBe(kind === "permission" ? 1 : 0);
        expect(probeCount(app, `${pending}-open-form`)).toBe(kind === "form" ? 1 : 0);
        expect(probeCount(app, `${pending}-row`)).toBe(0);
      } else {
        const kind = id === "form-focus" ? "form" : "permission";
        const trigger = mark(`pending-open-${kind}`);
        const tooltip = `${trigger}-tooltip`;
        expect(app.texts()).toContain(kind === "form" ? question : permission);
        expect(app.layout(trigger)!.y - app.layout(tooltip)!.y - app.layout(tooltip)!.height).toBe(6);
        expect(app.viewStyle(trigger)?.backgroundColor != null).toBe(id.endsWith("-focus"));
        if (kind === "form") await app.waitUntil(() => !app.shows(mark("pending-open-permission-tooltip")));
        expect(probeCount(app, `${pending}-open-${kind}`)).toBe(0);
      }
    });
  }
});
