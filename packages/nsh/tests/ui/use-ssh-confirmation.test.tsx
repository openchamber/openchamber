import { describe, expect, test } from "nsh/test";

import { sshConfirmationStates } from "../../src/ui/use-ssh-confirmation.states";
import interactions from "../../units/use-ssh-confirmation/interactions.json";
import reactDark from "../../units/use-ssh-confirmation/react.dark.layout.json";
import reactLight from "../../units/use-ssh-confirmation/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { expectHeightsAndFills, type ReferenceDump } from "../helpers/reference-a";

const unit = "use-ssh-confirmation";
const nested = `${unit}-nested`;
const popup = `id:${unit}-popup`;
const password = "label:SSH password (optional)";
type TextReference = { nodes: Array<ReferenceDump["nodes"][number] & { text?: string | null }> };
const reference = {
  light: reactLight,
  dark: reactDark,
} satisfies Record<"dark" | "light", TextReference>;
const keys = { Escape: "escape", Enter: "return", Tab: "tab" };
const answers = new Map([
  [`${unit}-confirmed`, true],
  [`${unit}-cancelled`, false],
  [`${unit}-escape`, false],
  [`${unit}-enter-declines`, false],
  [`${unit}-tab-to-action`, true],
  [`${unit}-tab-to-close`, false],
]);

describe("useSshConfirmation", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's text, height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      // The dialog moves the focus just after it opens, and React's reference shows the focused control.
      const focused = reference[scheme].nodes.find((node) => node.testID === "use-ssh-confirmation-cancel")?.background;
      await app.waitUntil(() => matchesReactColor(app.viewStyle("id:use-ssh-confirmation-cancel")?.backgroundColor, focused));
      expectHeightsAndFills(app, reference[scheme]);
      for (const { text } of reference[scheme].nodes) if (text) expect(app.texts()).toContain(text);
    });
  }

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(scenario.from);
      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("key" in step && (step.key === "Escape" || step.key === "Enter" || step.key === "Tab")) await app.keyboard.press(keys[step.key]);
      }
      const answer = answers.get(scenario.id);
      if (answer !== undefined) {
        await app.waitFor(popup, { state: "gone" });
        expect(probeCount(app, `primary:${answer}`)).toBe(1);
        expect(probeCount(app, `primary:${!answer}`) + probeCount(app, "primary:null")).toBe(0);
      } else {
        expect(app.shows(`id:${scenario.from}-popup`)).toBe(true);
        expect(probeCount(app, "primary:true") + probeCount(app, "primary:false") + probeCount(app, "primary:null")).toBe(0);
        if (scenario.from.endsWith("-closed")) expect(probeCount(app, "trigger")).toBe(1);
        if (scenario.id.endsWith("-hover")) {
          const expected = (reference.light satisfies TextReference).nodes.find((node: TextReference["nodes"][number]) => node.testID === `${unit}-action`);
          expectReactBox({ id: `${unit}-action`, hover: app.viewStyle(`id:${unit}-action`)?.backgroundColor ?? null }, {
            id: `${unit}-action`, hover: expected?.states?.hover?.background,
          });
        }
      }
    });
  }

  test("the dialog, Cancel, Save changes and Close have their accessible names", async () => {
    const app = await openUnit(unit);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("SSH machine");
    expect(dialog?.description).toBe("Store SSH password in plaintext on disk?");
    for (const [selector, name] of [
      [`id:${unit}-cancel`, "Cancel"], [`id:${unit}-action`, "Save changes"], ["label:Close", "Close"],
    ]) {
      const button = app.accessibility(selector);
      expect({ role: button?.role, name: button?.name }).toEqual({ role: "button", name });
    }
    await app.press("label:Close");
    await app.waitFor(popup, { state: "gone" });
    expect(probeCount(app, "primary:false")).toBe(1);
  });

  test("a press outside the popup declines once", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${unit}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(popup, { state: "gone" });
    expect(probeCount(app, "primary:false")).toBe(1);
  });

  test("the phone dialog sits at the bottom as a sheet", async () => {
    const id = `${unit}-sheet`;
    const app = await openUnit(id, { width: 390, height: 844 });
    await app.waitFor(`id:${id}-popup`);
    const layout = app.layout(`id:${id}-popup`);
    expect(layout?.width).toBe(390);
    expect(layout ? layout.y + layout.height : null).toBe(844);
  });

  test("a disabled trigger and a direct request cannot open without a selected machine", async () => {
    const id = `${unit}-no-instance`;
    const app = await openUnit(id);
    expect(app.accessibility(`id:${id}-trigger`)?.disabled).toBe(true);
    await expect(app.press(`id:${id}-trigger`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "trigger")).toBe(0);
    await app.host.send("ssh-confirmation:ask");
    expect(probeCount(app, "secondary:null")).toBe(1);
    expect(app.count(`id:${id}-popup`)).toBe(0);
  });

  test("a concurrent request returns null without replacing the first question", async () => {
    const app = await openUnit(unit);
    await app.host.send("ssh-confirmation:ask");
    expect(probeCount(app, "secondary:null")).toBe(1);
    expect(app.shows(popup)).toBe(true);
    await app.press(`id:${unit}-action`);
    expect(probeCount(app, "primary:true")).toBe(1);
  });

  test("the underlying form can take keyboard input after cancelling, confirming and pressing Escape", async () => {
    const app = await openUnit(nested);
    for (const [choice, text] of [["cancel", "a"], ["action", "b"], ["escape", "c"]]) {
      await app.press(`id:${nested}-trigger`);
      await app.waitFor(`id:${nested}-popup`);
      if (choice === "escape") await app.keyboard.press("escape");
      else await app.press(`id:${nested}-${choice}`);
      await app.waitFor(`id:${nested}-popup`, { state: "gone" });
      await app.wait(50);
      await app.keyboard.press("shift+tab");
      await app.keyboard.press(text);
    }
    expect(app.value(password)).toBe("abc");
    expect(probeCount(app, "trigger")).toBe(3);
    expect(probeCount(app, "primary:false")).toBe(2);
    expect(probeCount(app, "primary:true")).toBe(1);
  });

  test("switching machines and unmounting both abandon the pending choice", async () => {
    const app = await openUnit(nested);
    await app.press(`id:${nested}-trigger`);
    await app.waitFor(`id:${nested}-popup`);
    await app.host.send("ssh-confirmation:switch");
    await app.waitFor(`id:${nested}-popup`, { state: "gone" });
    expect(probeCount(app, "primary:null")).toBe(1);

    await app.press(`id:${nested}-trigger`);
    await app.waitFor(`id:${nested}-popup`);
    await app.host.send("ssh-confirmation:unmount");
    await app.waitFor(`id:${nested}-popup`, { state: "gone" });
    expect(probeCount(app, "primary:null")).toBe(2);
    expect(probeCount(app, "primary:false") + probeCount(app, "primary:true")).toBe(0);
  });

  for (const state of sshConfirmationStates.filter((state) => state.id.endsWith("-narrow") || state.id.endsWith("-rtl"))) {
    test(`shows the prompt in ${state.id}`, async () => {
      const app = await openUnit(state.id, { width: state.width, height: state.height });
      await app.waitFor(`id:${state.id}-popup`);
      const action = app.accessibility(`id:${state.id}-action`);
      expect(action?.role).toBe("button");
      if (state.direction === "rtl") {
        expect(action?.name).toBe("حفظ التغييرات");
        expect(app.layout(`id:${state.id}-action`)?.x).toBeLessThan(app.layout(`id:${state.id}-cancel`)?.x ?? 0);
      } else {
        expect(action?.name).toBe("Retry");
        expect(app.layout(`id:${state.id}-message`)?.height).toBeGreaterThan(18);
      }
    });
  }
});
