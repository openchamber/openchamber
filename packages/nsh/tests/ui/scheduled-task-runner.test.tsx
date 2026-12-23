import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";

import { homeName, longName, runnerCaseId, scheduledTaskRunnerId, scheduledTaskRunnerStates } from "../../src/ui/scheduled-task-runner.states";
import interactionCases from "../../units/scheduled-task-runner/interactions.json";
import reactDark from "../../units/scheduled-task-runner/react.dark.layout.json";
import reactLight from "../../units/scheduled-task-runner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

type Interaction = {
  id: string;
  from: string;
  steps: { press?: string; hover?: string; key?: string; waitFor?: string }[];
};

const interactions: Interaction[] = interactionCases;
const named = "Läuft auf " + homeName;
const unknown = "Läuft auf einem anderen Gerät";
const action = "Auf diesem Gerät ausführen";
const button = (name: string) => `${runnerCaseId(name)}-button`;
const line = (name: string) => `${runnerCaseId(name)}-line`;
const shown = [
  ["named", named],
  ["disabled", named],
  ["missing-device", unknown],
  ["unnamed-device", unknown],
  ["blank-name", unknown],
  ["narrow", `Läuft auf ${longName}`],
  ["rtl", named],
] as const;

async function openRunner(options?: Omit<OpenOptions, "host">) {
  const app = await openUnit(scheduledTaskRunnerId, options);
  await app.waitFor(`id:${line("named")}`);
  return app;
}

describe("ScheduledTaskRunnerLine and RunHereButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each frame and visible runner has React's height, fill and text (${scheme})`, async () => {
      const app = await openRunner({ colorScheme: scheme });
      const nodes: (ReferenceNode & { text?: string })[] = react.nodes;
      for (const { id, props } of scheduledTaskRunnerStates) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
        for (const part of ["line", "line-icon", "button", "button-icon"]) {
          expect(nodes.some((node) => node.testID === `${id}-${part}`)).toBe(Boolean(props.otherRunner));
        }
      }
      expectHeightsAndFills(app, { nodes });
      const texts = app.texts();
      for (const node of nodes) if (node.text?.trim()) expect(texts).toContain(node.text.trim());
    });

    for (const interaction of interactions) {
      test(`${interaction.id} (${scheme})`, async () => {
        const app = await openRunner({ colorScheme: scheme });
        expect(app.shows(`id:${interaction.from}`)).toBe(true);
        for (const step of interaction.steps) {
          if (step.press) await app.press(`id:${step.press}`);
          if (step.hover) await app.hover(`id:${step.hover}`);
          if (step.key) await app.keyboard.press(step.key.toLowerCase());
          if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }

        const hovered = interaction.steps.find((step) => step.hover)?.hover;
        if (hovered) {
          const node = react.nodes.find((entry: ReferenceNode) => entry.testID === hovered);
          expect(node?.states?.hover?.background).toBeTruthy();
          expectReactBox({ id: hovered, hover: app.viewStyle(`id:${hovered}`)?.backgroundColor ?? null }, {
            id: hovered, hover: node?.states?.hover?.background,
          });
        }

        const activated = interaction.steps.find((step) => step.waitFor)?.waitFor?.replace(/-ran$/, "-button");
        for (const [name] of shown) {
          const id = button(name);
          expect(probeCount(app, id)).toBe(id === activated ? 1 : 0);
        }

        if (interaction.steps.length === 1 && interaction.steps[0]?.key === "Tab") {
          await app.keyboard.press("enter");
          expect(probeCount(app, `${interaction.from}-button`)).toBe(1);
        }
      });
    }
  }

  test("names a known runner, falls back for missing or blank names, and keeps the full narrow label", async () => {
    const app = await openRunner();
    for (const [name, label] of shown) {
      expect(app.shows(`id:${line(name)} >> text:${label}`)).toBe(true);
      expect(app.accessibility(`id:${line(name)}-icon`)).toBeNull();
      expect(app.accessibility(`id:${button(name)}-icon`)).toBeNull();
      expect(app.accessibility(`id:${button(name)}`)).toMatchObject({
        role: "button",
        name: action,
        disabled: name === "disabled",
      });
    }
    expect(app.layout(`id:${line("named")}-icon`)?.x).toBe(app.layout(`id:${runnerCaseId("named")}`)?.x);
    const rtl = app.layout(`id:${runnerCaseId("rtl")}`)!;
    const icon = app.layout(`id:${line("rtl")}-icon`)!;
    expect(icon.x + icon.width).toBe(rtl.x + rtl.width);
  });

  test("hides both components when no other runner is reported", async () => {
    const app = await openRunner();
    for (const name of [
      "current-device", "enabled-here", "sync-off", "unsynced", "no-runner", "loop-file",
      "accounts-unavailable", "accounts-unavailable-unknown",
    ]) {
      expect(app.count(`id:${line(name)}`)).toBe(0);
      expect(app.count(`id:${button(name)}`)).toBe(0);
    }
  });

  test("each enabled action calls its own handler once and the disabled action does nothing", async () => {
    const app = await openRunner();
    for (const [name] of shown) {
      const id = button(name);
      if (name === "disabled") {
        expect(app.enabled(`id:${id}`)).toBe(false);
        await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(app.viewStyle(`id:${id}`)?.opacity).toBe(0.5);
        expect(app.shows(`id:${runnerCaseId(name)}-ran`)).toBe(false);
        expect(probeCount(app, id)).toBe(0);
      } else {
        await app.press(`id:${id}`);
        expect(app.shows(`id:${runnerCaseId(name)}-ran`)).toBe(true);
        expect(probeCount(app, id)).toBe(1);
      }
    }
  });
});
