import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { confirmID, localeID, machineUpdateControlStates, machineUpdateID, machineUpdateStatusStates } from "../../src/ui/machine-update-action.states";
import interactions from "../../units/machine-update-action/interactions.json";
import reactDark from "../../units/machine-update-action/react.dark.layout.json";
import reactLight from "../../units/machine-update-action/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "machine-update-action";
const states = [...machineUpdateStatusStates, ...machineUpdateControlStates];
const selector = (part: string) => `id:${machineUpdateID(part)}`;

async function play(name: string) {
  const interaction = interactions.find(({ id }) => id === machineUpdateID(name));
  if (!interaction) throw new Error(`Missing interaction: ${name}`);
  const app = await openUnit(UNIT, {}, { state: interaction.from });
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
  return app;
}

function calls(app: App, kind: string, part: string) {
  return probeCount(app, `${kind}:${machineUpdateID(part)}`);
}

function count(app: App, id: string) {
  return app.count(`id:${id}`);
}

describe("MachineUpdateAction", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`states match React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const ids = states.flatMap(({ id, part }) => part === "call" ? [`${id}-action`, `${id}-status`] : [id]);
      for (const id of [...ids, localeID]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: count(app, id) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({
          id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows React's texts, including progress while it suppresses availability", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.trimEnd());
    expect(app.accessibility(selector("installing"))?.name).toBe("Updating OpenChamber on Studio");
    expect(app.accessibility(selector("restarting"))?.name).toBe("Waiting for Studio to restart");
    expect(app.count(selector("progress-only"))).toBe(0);
    expect(app.count(selector("call-status"))).toBe(0);
    expect(app.count(selector("call-missing-action"))).toBe(0);
    expect(app.count(selector("call-unlinked-action"))).toBe(0);
  });

  test("idle machines request and start once, without activating the parent", async () => {
    const app = await play("row-started");
    expect(calls(app, "request", "row")).toBe(1);
    expect(calls(app, "start", "row")).toBe(1);
    expect(calls(app, "parent", "row")).toBe(0);
    expect(count(app, confirmID)).toBe(0);
    expect(app.count(selector("row"))).toBe(0);
  });

  test("disabled actions never request an update", async () => {
    const app = await openUnit(UNIT);
    for (const part of ["row-disabled", "named-disabled", "icon-disabled"]) {
      await expect(app.press(selector(part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(calls(app, "request", part)).toBe(0);
      expect(calls(app, "start", part)).toBe(0);
    }
  });

  test("all action variants have button roles and names", async () => {
    const app = await openUnit(UNIT);
    const actions = [
      ["row", "Update"],
      ["named", "Update Studio"],
      ["icon", "Update OpenChamber on Studio (2.8.0 → 2.9.0)"],
      ["row-disabled", "Update"],
      ["named-disabled", "Update Studio"],
      ["icon-disabled", "Waiting for Studio to restart"],
      ["call-action", "Update West Studio"],
      ["call-progress-action", "Update Studio"],
    ] as const;
    for (const [part, name] of actions) expect(app.accessibility(selector(part))).toMatchObject({ role: "button", name });
  });

  test("hover reveals the versions and keyboard focus reveals the named action's hint", async () => {
    const hover = await play("icon-hover");
    expect(hover.texts()).toContain("Update OpenChamber on Studio (2.8.0 → 2.9.0)");
    expect(calls(hover, "request", "icon")).toBe(0);
    const focus = await play("named-focus");
    expect(focus.texts()).toContain("Update OpenChamber on Studio (2.8.0 → 2.9.0)");
    await focus.keyboard.press("escape");
    await focus.waitFor(selector("named-tooltip"), { state: "gone" });
    expect(calls(focus, "request", "named")).toBe(0);
  });

  test("confirming a busy machine starts once and closes the dialog", async () => {
    const app = await play("icon-confirmed");
    expect(calls(app, "request", "icon")).toBe(1);
    expect(calls(app, "start", "icon")).toBe(1);
    expect(calls(app, "parent", "icon")).toBe(0);
    expect(probeCount(app, "close")).toBe(1);
    await app.waitFor(`id:${confirmID}`, { state: "gone" });
  });

  for (const path of ["named-escaped", "named-enter-cancelled"]) {
    test(`${path} closes without starting the update`, async () => {
      const app = await play(path);
      await app.waitFor(`id:${confirmID}`, { state: "gone" });
      expect(calls(app, "request", "named")).toBe(1);
      expect(calls(app, "start", "named")).toBe(0);
      expect(probeCount(app, "close")).toBe(1);
    });
  }

  test("the dialog describes the interrupted sessions and names every control", async () => {
    const app = await openUnit(UNIT);
    await app.press(selector("named"));
    await app.waitFor(`id:${confirmID}`);
    expect(app.accessibility("role:dialog")?.name).toBe("Update OpenChamber on Studio?");
    expect(app.texts()).toContain("3 sessions are running on Studio. They will be interrupted while OpenChamber restarts.");
    expect(app.accessibility(`id:${confirmID}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(`id:${confirmID}-accept`)).toMatchObject({ role: "button", name: "Update and restart" });
    expect(app.accessibility("label:Close")?.role).toBe("button");
    await app.press(`id:${confirmID}-cancel`);
    await app.waitFor(`id:${confirmID}`, { state: "gone" });
    await app.press(selector("call-action"));
    await app.waitFor(`id:${confirmID}`);
    expect(app.texts()).toContain("1 session is running on West Studio. It will be interrupted while OpenChamber restarts.");
    await app.press("label:Close");
    await app.waitFor(`id:${confirmID}`, { state: "gone" });
    expect(calls(app, "start", "named") + calls(app, "start", "call")).toBe(0);
    expect(probeCount(app, "close")).toBe(2);
  });

  test("changing to Arabic translates the update status", async () => {
    const app = await play("translated");
    expect(app.texts()).toContain("يتوفر تحديث: 2.8.0 ← 2.9.0");
  });
});
