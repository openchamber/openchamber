import { describe, expect, test } from "nsh/test";

import { machinePickerEmptyState, machinePickerStates } from "../../src/ui/machine-picker.states";
import interactions from "../../units/machine-picker/interactions.json";
import reactDark from "../../units/machine-picker/react.dark.layout.json";
import reactLight from "../../units/machine-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const unit = "machine-picker";
const build = "000000000001";
const workshop = "000000000005";

describe("MachinePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expectReferenceBoxes(app, react);
      for (const { id } of machinePickerStates) expect(app.shows(`id:${id}`)).toBe(true);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} (${scheme})`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
        for (const step of steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          else if ("hover" in step) await app.hover(`id:${step.hover}`);
          else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
          else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }
        const pick = id === "machine-picker-enter" ? workshop
          : id === "machine-picker-press" || id === "machine-picker-space" ? build : undefined;
        const machines = machinePickerStates.find((state) => state.id === from)?.props.machines ?? [];
        for (const machine of machines) {
          expect(probeCount(app, `${from}:onPick:${machine.id}`)).toBe(Number(machine.id === pick));
        }
        if (pick) {
          expect(app.accessibility(`id:${from}-picked`)?.name).toBe(machines.find((machine) => machine.id === pick)?.name);
        } else {
          const row = `${from}-${build}`;
          const fill = referenceState(react, row, "hover");
          expect(fill).not.toBeNull();
          expectReactBox({ id: row, fill: app.viewStyle(`id:${row}`)?.backgroundColor ?? null }, { id: row, fill });
          expect(app.shows(`id:${from}-picked`)).toBe(false);
        }
      });
    }
  }

  test("presses choose the named online machine; unavailable rows explain why they are disabled", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of machinePickerStates) {
      let previousY = -1;
      for (const machine of props.machines ?? []) {
        const row = `id:${id}-${machine.id}`;
        const name = `${machine.name}${machine.reach === "online" ? "" : machine.reach === "checking" ? " Checking" : " offline"}`;
        const node = app.accessibility(row);
        expect(node?.role).toBe("button");
        expect(node?.name).toBe(name);
        const y = app.layout(row)?.y ?? -1;
        expect(y).toBeGreaterThan(previousY);
        previousY = y;

        if (machine.reach === "online") {
          expect(app.enabled(row)).toBe(true);
          await app.press(row);
          expect(probeCount(app, `${id}:onPick:${machine.id}`)).toBe(1);
          expect(app.accessibility(`id:${id}-picked`)?.name).toBe(machine.name);
        } else {
          expect(node?.disabled).toBe(true);
          expect(app.enabled(row)).toBe(false);
          await expect(app.press(row)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${id}:onPick:${machine.id}`)).toBe(0);
        }
      }
    }
  });

  test("with no machines, shows the localized Settings hint and no controls", async () => {
    const { id } = machinePickerEmptyState;
    const app = await openUnit(id);
    await app.waitFor(`id:${id}`);
    expect(app.texts()).toEqual(["Ви ще не додали іншої машини. Додайте її в розділі Налаштування › Машини."]);
    expect(app.count(`id:${id}-000000000001`)).toBe(0);
    expect(app.count(`id:${id}-picked`)).toBe(0);
  });
});
