import { describe, expect, test } from "nsh/test";

import { accountConsentPromptState, accountConsentPromptStates } from "../../src/ui/account-consent-prompt.states";
import interactions from "../../units/account-consent-prompt/interactions.json";
import reactDark from "../../units/account-consent-prompt/react.dark.layout.json";
import reactLight from "../../units/account-consent-prompt/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "account-consent-prompt";
const base = `${unit}-base`;
const allow = `id:${base}-allow`;
const decline = `id:${base}-decline`;
const yes = "answer:fixture-request:true";
const no = "answer:fixture-request:false";
const title = "Set up this computer with an account?";

function openState(id: string, colorScheme: "light" | "dark" = "light") {
  const { width, height } = accountConsentPromptState(id);
  return openUnit(unit, { width, height, colorScheme }, { state: id });
}

type ConsentReference = { nodes: (ReferenceNode & { text?: string })[] };

const allowActions = new Set(["press-allow", "keyboard-allow", "retry"]);
const declineActions = new Set(["press-decline", "keyboard-decline"]);

describe("AccountConsentPrompt", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the captured React heights, fills and text in ${scheme}`, async () => {
      const reference: ConsentReference = react;
      for (const part of [base, `${base}-title`, `${base}-description`, `${base}-allow`, `${base}-decline`]) {
        expect(reference.nodes.some((node) => node.testID === part)).toBe(true);
      }
      for (const { id, props } of accountConsentPromptStates) {
        const nodes = reference.nodes.filter((node) => node.testID === id || node.testID?.startsWith(`${id}-`));
        if (!nodes.length && id !== base) continue;
        const app = await openState(id, scheme);
        if (props.current) await app.waitFor(`id:${id}`);
        for (const node of nodes) expect(app.layout(`id:${node.testID}`)).not.toBeNull();
        expect(app.count(`id:${id}`)).toBe(props.current ? 1 : 0);
        expectHeightsAndFills(app, { nodes });
        for (const node of nodes) if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("without a request no dialog or action is present", async () => {
    const app = await openState(`${unit}-empty`);
    expect(app.count("role:dialog")).toBe(0);
    expect(app.count("role:button")).toBe(0);
  });

  test("names the dialog, describes the request and names both actions", async () => {
    const app = await openState(base);
    expect(app.accessibility("role:dialog")?.name).toBe(title);
    expect(app.accessibility("role:dialog")?.description).toContain("alex@example.test");
    expect(app.accessibility(`id:${base}-title`)?.role).toBe("header");
    for (const [selector, name] of [[decline, "Decline"], [allow, "Allow"]]) {
      const action = app.accessibility(selector);
      expect(action?.role).toBe("button");
      expect(action?.name).toBe(name);
    }
    expect(app.count("role:button")).toBe(2);
  });

  test("without an email the prompt still describes account setup and opens no other action", async () => {
    const id = `${unit}-no-email`;
    const app = await openState(id);
    expect(app.accessibility("role:dialog")?.description).toContain("with an OpenChamber account");
    await app.press(`id:${id}-decline`);
    await app.waitFor(`id:${id}`, { state: "gone" });
    expect([probeCount(app, yes), probeCount(app, no)]).toEqual([0, 1]);
  });

  for (const choice of ["allow", "decline"] as const) {
    test(`while sending ${choice}, only that action spins and neither action can be pressed`, async () => {
      const id = `${unit}-${choice === "allow" ? "allowing" : "declining"}`;
      const app = await openState(id);
      for (const action of ["allow", "decline"]) {
        const selector = `id:${id}-${action}`;
        expect(app.accessibility(selector)?.disabled).toBe(true);
        expect(app.count(`${selector}-spinner`)).toBe(action === choice ? 1 : 0);
        await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      await app.keyboard.press("tab");
      await app.keyboard.press("return");
      expect([probeCount(app, yes), probeCount(app, no)]).toEqual([0, 0]);
    });
  }

  test("the backdrop does not dismiss or answer the request", async () => {
    const app = await openState(base);
    await app.press(`id:${base}-backdrop`, { position: { x: 8, y: 8 } });
    expect(app.shows(`id:${base}`)).toBe(true);
    expect([probeCount(app, yes), probeCount(app, no)]).toEqual([0, 0]);
  });

  test("a narrow window stacks the actions with Allow above Decline", async () => {
    const id = `${unit}-narrow`;
    const app = await openState(id);
    expect(app.layout(`id:${id}-allow`)?.y).toBeLessThan(app.layout(`id:${id}-decline`)?.y ?? 0);
  });

  test("a mobile consent prompt stays at the bottom and requires a choice", async () => {
    const id = `${unit}-mobile`;
    const app = await openState(id);
    await app.waitFor(`id:${id}`);
    const sheet = app.layout(`id:${id}`);
    if (!sheet) throw new Error("Expected the mobile consent sheet");
    expect(sheet.y + sheet.height).toBe(800);
    await app.keyboard.press("escape");
    expect(app.shows(`id:${id}`)).toBe(true);
    expect([probeCount(app, yes), probeCount(app, no)]).toEqual([0, 0]);
  });

  test("Arabic labels and the action row follow the right-to-left locale", async () => {
    const id = `${unit}-rtl`;
    const app = await openState(id);
    await app.waitFor(`id:${id}`);
    expect(app.accessibility(`id:${id}-allow`)?.name).toBe("سماح");
    expect(app.accessibility(`id:${id}-decline`)?.name).toBe("رفض");
    expect(app.layout(`id:${id}-allow`)?.x).toBeLessThan(app.layout(`id:${id}-decline`)?.x ?? 0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      const suffix = id.slice(unit.length + 1);
      const restFill = app.viewStyle(allow)?.backgroundColor;
      if (suffix === "retry") expect(app.texts()).toContain("Your answer did not reach OpenChamber. Try again.");
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) {
          await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        }
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      expect([probeCount(app, yes), probeCount(app, no)]).toEqual([Number(allowActions.has(suffix)), Number(declineActions.has(suffix))]);
      if (suffix === "retry") {
        await app.waitFor(`id:${from}`, { state: "gone" });
      } else {
        expect(app.shows(`id:${from}`)).toBe(true);
      }
      if (suffix === "hover-allow") expect(app.viewStyle(allow)?.backgroundColor).not.toBe(restFill);
    });
  }
});
