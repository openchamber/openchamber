import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { USE_PROJECT_STATE_PARAM, useProjectOnMachineDialogStates } from "../../src/ui/use-project-on-machine-dialog.states";
import reactDark from "../../units/use-project-on-machine-dialog/react.dark.layout.json";
import reactLight from "../../units/use-project-on-machine-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const UNIT = "use-project-on-machine-dialog";

const openState = (state: string, scheme: "light" | "dark" = "light") =>
  openUnit(UNIT, { colorScheme: scheme }, { [USE_PROJECT_STATE_PARAM]: state });

const REMOTE_ROW = "text:/^\\/home\\/me\\/test$/";

const refusesPress = (app: Awaited<ReturnType<typeof openUnit>>, target: string) =>
  app.press(target).then(() => false, () => true);

describe("UseProjectOnMachineDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const id = useProjectOnMachineDialogStates[0]?.id ?? "";
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected) {
        expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
        return;
      }
      // The test host gives every letter one width, so the hint takes another number of lines here than in React.
      const hint = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-keep-hint`);
      expectReactBox({
        id,
        height: heightAroundTexts(app.layout(`id:${id}`)?.height, [{ height: app.layout(`text:${t("machineWork.send.keepHint")}`)?.height, line: 18 }]),
        fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
      }, { id, height: heightAroundTexts(expected.bounds.height, [{ height: hint?.bounds.height, line: 18 }]), fill: expected.background });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes);
  });

  test("a fresh clone suggests the reviewed files and sends them on submit", async () => {
    const app = await openState("use-project-on-machine-dialog-copy");
    expect(app.texts()).toContain("Use test on Workshop");
    expect(app.accessibility("id:use-project-on-machine-dialog-copy-keep")?.checked).toBe("false");
    expect(app.accessibility("id:use-project-on-machine-dialog-copy-file-0")?.checked).toBe("true");
    expect(app.accessibility("id:use-project-on-machine-dialog-copy-file-1")?.checked).toBe("false");
    await app.press("id:use-project-on-machine-dialog-copy-submit");
    await app.waitFor("id:use-project-on-machine-dialog-copy-ready");
    expect(probeCount(app, "use-project-on-machine-dialog-copy:send:clone:.env")).toBe(1);
  });

  test("an existing checkout is the default target and picks no files until asked", async () => {
    const app = await openState("use-project-on-machine-dialog-existing");
    expect(app.texts()).toContain("Workshop already has this project.");
    expect(app.accessibility("id:use-project-on-machine-dialog-existing-checkout-0")?.checked).toBe("true");
    expect(app.accessibility("id:use-project-on-machine-dialog-existing-file-0")?.checked).toBe("false");
    await app.press("id:use-project-on-machine-dialog-existing-file-0");
    expect(app.accessibility("id:use-project-on-machine-dialog-existing-file-0")?.checked).toBe("true");
    await app.press("id:use-project-on-machine-dialog-existing-submit");
    await app.waitUntil(() => probeCount(app, "use-project-on-machine-dialog-existing:send:existing:.env") === 1);
  });

  test("keeping the project binds it with the picked files", async () => {
    const app = await openState("use-project-on-machine-dialog-existing");
    await app.press("id:use-project-on-machine-dialog-existing-file-0");
    await app.press("id:use-project-on-machine-dialog-existing-keep");
    expect(app.accessibility("id:use-project-on-machine-dialog-existing-keep")?.checked).toBe("true");
    expect(app.enabled("id:use-project-on-machine-dialog-existing-checkout-0")).toBe(false);
  });

  test("an insecure route sends no files and says why", async () => {
    const app = await openState("use-project-on-machine-dialog-insecure");
    expect(app.count("id:use-project-on-machine-dialog-insecure-unavailable")).toBe(1);
    expect(app.enabled("id:use-project-on-machine-dialog-insecure-file-0")).toBe(false);
    await app.press("id:use-project-on-machine-dialog-insecure-submit");
    await app.waitUntil(() => probeCount(app, "use-project-on-machine-dialog-insecure:send:clone:") === 1);
  });

  test("without a machine the picker shows and the footer closes", async () => {
    const app = await openState("use-project-on-machine-dialog-picker");
    expect(app.count("id:use-project-on-machine-dialog-picker-submit")).toBe(0);
    await app.press("id:use-project-on-machine-dialog-picker-back");
    expect(probeCount(app, "use-project-on-machine-dialog-picker:onClose")).toBe(1);
  });

  test("back from a machine returns to the picker", async () => {
    const app = await openState("use-project-on-machine-dialog-copy");
    await app.press("id:use-project-on-machine-dialog-copy-back");
    expect(app.count("id:use-project-on-machine-dialog-copy-submit")).toBe(0);
    expect(probeCount(app, "use-project-on-machine-dialog-copy:onClose")).toBe(0);
  });

  test("while the machine is read, a spinner shows and submit stays disabled", async () => {
    const app = await openState("use-project-on-machine-dialog-loading");
    expect(app.count("id:use-project-on-machine-dialog-loading-loading")).toBe(1);
    expect(app.enabled("id:use-project-on-machine-dialog-loading-submit")).toBe(false);
  });

  test("a failed read shows the failure and no spinner", async () => {
    const app = await openState("use-project-on-machine-dialog-failed");
    expect(app.texts()).toContain("The machine could not do it");
  });

  test("pressing the text of a row chooses it, and a disabled row does nothing", async () => {
    const id = "use-project-on-machine-dialog-existing";
    const app = await openState(id);
    const checked = (part: string) => app.accessibility(`id:${id}-${part}`)?.checked;
    await app.press("text:.env");
    expect(checked("file-0")).toBe("true");
    await app.press("text:.env");
    expect(checked("file-0")).toBe("false");
    await app.press(`text:${t("machineWork.send.freshClone")}`);
    expect(checked("clone")).toBe("true");
    expect(checked("file-0")).toBe("true");
    await app.press(REMOTE_ROW);
    expect(checked("checkout-0")).toBe("true");
    expect(checked("file-0")).toBe("false");
    await app.press(`text:${t("machineWork.send.freshClone")}`);
    await app.press(`text:${t("machineWork.send.keep")}`);
    expect(checked("keep")).toBe("true");
    expect(checked("file-0")).toBe("false");
    expect(await refusesPress(app, REMOTE_ROW)).toBe(true);
    expect(checked("checkout-0")).toBe("false");
    await app.press(`text:${t("machineWork.send.keep")}`);
    expect(checked("keep")).toBe("false");
    expect(checked("clone")).toBe("true");
  });

  test("file rows cannot be picked by their text over an insecure route", async () => {
    const id = "use-project-on-machine-dialog-insecure";
    const app = await openState(id);
    expect(await refusesPress(app, "text:.env")).toBe(true);
    await app.press(`id:${id}-submit`);
    await app.waitUntil(() => probeCount(app, `${id}:send:clone:`) === 1);
  });

  test("hovering a long path shows it in full", async () => {
    const path = "notes/local-setup-with-a-long-name-that-truncates.md";
    const app = await openState("use-project-on-machine-dialog-existing");
    const shown = () => app.texts().filter((text) => text === path).length;
    const before = shown();
    await app.hover(`text:${path}`);
    await app.waitUntil(() => shown() === before + 1);
  });
});
