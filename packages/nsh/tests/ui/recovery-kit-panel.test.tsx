import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { recoveryKitPanelStates } from "../../src/ui/recovery-kit-panel.states";
import interactions from "../../units/recovery-kit-panel/interactions.json";
import reactDark from "../../units/recovery-kit-panel/react.dark.layout.json";
import reactLight from "../../units/recovery-kit-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const parts = [
  "title", "description", "new-description", "kit", "kit-line-0", "kit-line-1", "copy", "download",
  "check-label", "check", "confirm", "cancel", "error",
];
/** Texts that wrap, with React's line height. The test host's letters have other widths, so the number of lines differs. */
const wrapping = [["description", 18], ["new-description", 18], ["kit-line-0", 26], ["kit-line-1", 26], ["check-label", 24], ["error", 18]] as const;
/** React's label is inline: its box is 17 px of a 24 px line. The port's Text has the whole line. */
const INLINE_LABEL = 24 - 17;
const SETUP = "recovery-kit-panel-setup";
const field = (id: string) => `id:${id}-check >> label:Type the last four characters of the kit`;
const KIT = "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA";

async function play(app: App, suffix: string) {
  const scenario = interactions.find(({ id }) => id === `recovery-kit-panel-${suffix}`);
  if (!scenario) throw new Error(`Missing interaction: ${suffix}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("type" in step && step.type) await app.type(field(scenario.from), step.text);
    else if ("key" in step && step.key === "Enter") await app.submit(field(scenario.from));
  }
}

type Bounds = { y: number; height: number };

/** The panel without its texts and its two rows of controls, which wrap by text width: only paddings and gaps are left. */
function paddingAndGaps(panel: Bounds, box: (part: string) => Bounds | undefined) {
  const row = (names: readonly string[]) => {
    const boxes = names.map(box).filter((bounds) => bounds !== undefined);
    return Math.max(...boxes.map(({ y, height }) => y + height)) - Math.min(...boxes.map(({ y }) => y));
  };
  const texts = ["title", "description", "new-description", "check-label", "error"].reduce((sum, name) => sum + (box(name)?.height ?? 0), 0);
  return panel.height - texts - row(["kit", "copy", "download"]) - row(["check", "confirm", "cancel"]);
}

describe("RecoveryKitPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("recovery-kit-panel", { colorScheme: scheme });
      for (const state of recoveryKitPanelStates) {
        const ids = [state.id, `${state.id}-frame`, ...parts.map((part) => `${state.id}-${part}`)];
        for (const id of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          if (state.props.kind === "setup" && id === `${state.id}-new-description`) {
            expect(expected).toBeUndefined();
            expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
            continue;
          }
          if (!expected) throw new Error(`Missing React layout for ${id}`);
          expect(app.count(`id:${id}`)).toBe(1);
          const fill = app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
          let height = app.layout(`id:${id}`)?.height;
          let reactHeight = expected.bounds.height;
          const layout = (part: string) => app.count(`id:${state.id}-${part}`) ? app.layout(`id:${state.id}-${part}`) ?? undefined : undefined;
          const reactLayout = (part: string) => {
            const bounds = react.nodes.find((node: { testID: string | null }) => node.testID === `${state.id}-${part}`)?.bounds;
            return bounds && part === "check-label" ? { ...bounds, height: bounds.height + INLINE_LABEL } : bounds;
          };
          const line = wrapping.find(([part]) => id === `${state.id}-${part}`)?.[1];
          if (id === state.id || id === `${state.id}-frame`) {
            height = paddingAndGaps(app.layout(`id:${id}`)!, layout);
            reactHeight = paddingAndGaps(expected.bounds, reactLayout);
          } else if (id === `${state.id}-check-label`) {
            reactHeight += INLINE_LABEL;
          }
          if (state.id === "recovery-kit-panel-narrow" && line && reactHeight >= line) {
            height = heightAroundTexts(height, [{ height, line }]);
            reactHeight = heightAroundTexts(reactHeight, [{ height: reactHeight, line }]);
          }
          expectReactBox({ id, height, fill }, { id, height: reactHeight, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("recovery-kit-panel");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the kit shows on two lines, five groups each", async () => {
    const app = await openUnit("recovery-kit-panel");
    const texts = app.texts();
    expect(texts).toContain("K7Q2-M9XD-4RTW-P8NB-Z3HC");
    expect(texts).toContain("6FJY-V2LS-Q5GE-T8KU-R4WA");
  });

  test("a new kit says it replaces the old one; a first kit does not", async () => {
    const app = await openUnit("recovery-kit-panel");
    expect(app.count("id:recovery-kit-panel-new-kit-new-description")).toBe(1);
    expect(app.count(`id:${SETUP}-new-description`)).toBe(0);
    expect(app.texts()).toContain("Save your new recovery kit");
    expect(app.texts()).toContain("Save your recovery kit");
  });

  test("copy and save each act once on the kit", async () => {
    const app = await openUnit("recovery-kit-panel");
    await play(app, "copied");
    await play(app, "download");
    expect(probeCount(app, `${SETUP}:copy:${KIT}`)).toBe(1);
    expect(app.texts()).toContain("Recovery kit copied");
    expect(probeCount(app, `${SETUP}:download:openchamber-recovery-kit.txt`)).toBe(1);
    const file = app.storage()[`${SETUP}:file`];
    expect(file).toContain(`\n${KIT}\n`);
    expect(file).toContain("\nAccount: bo@example.com\n");
  });

  test("a failed copy does not report success", async () => {
    const app = await openUnit("recovery-kit-panel");
    await play(app, "copy-failed");
    expect(probeCount(app, `recovery-kit-panel-copy-unavailable:copy:${KIT}`)).toBe(1);
    expect(app.count("id:recovery-kit-panel-copied")).toBe(0);
  });

  test("confirm waits for four characters, keeps at most eight, and sends the trimmed check", async () => {
    const app = await openUnit("recovery-kit-panel");
    expect(app.enabled(`id:${SETUP}-confirm`)).toBe(false);
    await app.type(field(SETUP), " R4");
    expect(app.enabled(`id:${SETUP}-confirm`)).toBe(false);
    await app.type(field(SETUP), "WA");
    expect(app.enabled(`id:${SETUP}-confirm`)).toBe(true);
    await app.press(`id:${SETUP}-confirm`);
    expect(probeCount(app, `${SETUP}:onConfirm:R4WA`)).toBe(1);
    await app.type(field(SETUP), "123456789");
    expect((app.value(field(SETUP)) ?? "").length).toBeLessThan(9);
  });

  test("Enter in the check field confirms like the button", async () => {
    const app = await openUnit("recovery-kit-panel");
    await play(app, "keyboard-confirmed");
    expect(probeCount(app, "recovery-kit-panel-new-kit:onConfirm:R4WA")).toBe(1);
  });

  test("clicking a valid confirmation sends the trimmed value", async () => {
    const app = await openUnit("recovery-kit-panel");
    await play(app, "confirmed");
    expect(probeCount(app, `${SETUP}:onConfirm:R4WA`)).toBe(1);
  });

  test("while busy, neither confirm nor cancel acts", async () => {
    const app = await openUnit("recovery-kit-panel");
    const id = "recovery-kit-panel-busy";
    await play(app, "busy-submit");
    expect(app.enabled(`id:${id}-confirm`)).toBe(false);
    expect(app.enabled(`id:${id}-cancel`)).toBe(false);
    await expect(app.press(`id:${id}-confirm`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(`id:${id}-cancel`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id}:onConfirm:R4WA`)).toBe(0);
    expect(probeCount(app, `${id}:onCancel`)).toBe(0);
    await play(app, "cancelled");
    expect(probeCount(app, `${SETUP}:onCancel`)).toBe(1);
  });

  test("controls are buttons and a labelled field", async () => {
    const app = await openUnit("recovery-kit-panel");
    for (const part of ["copy", "download", "confirm", "cancel"]) expect(app.accessibility(`id:${SETUP}-${part}`)?.role).toBe("button");
    expect(app.value(field(SETUP))).toBe("");
    expect(app.texts()).toContain("Those are not the last four characters. Check the kit you saved.");
  });
});
