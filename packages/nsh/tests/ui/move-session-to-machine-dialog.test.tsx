import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { moveFixtureState, moveRejected } from "../../src/ui/move-session-to-machine-dialog.states";
import interactions from "../../units/move-session-to-machine-dialog/interactions.json";
import reactDark from "../../units/move-session-to-machine-dialog/react.dark.layout.json";
import reactLight from "../../units/move-session-to-machine-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "move-session-to-machine-dialog";
const references = { light: reactLight, dark: reactDark };
const selector = (id: string, part?: string) => `id:${id}${part ? `-${part}` : ""}`;
const keys = new Map([["Escape", "escape"], ["Enter", "return"], ["Space", "space"], ["Tab", "tab"]]);

function openState(stateId: string, colorScheme: "light" | "dark" = "light") {
  const { id, width, height } = moveFixtureState(stateId);
  return openUnit(unit, { width, height, colorScheme }, { state: id });
}

async function play(app: App, interaction: typeof interactions[number]) {
  for (const step of interaction.steps) {
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
  }
}

async function expectDisabled(app: App, target: string) {
  expect(app.enabled(target)).toBe(false);
  expect(app.accessibility(target)?.disabled).toBe(true);
  await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

describe("MoveSessionToMachineDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`draws the reference heights, fills and text in ${scheme}`, async () => {
      const id = moveFixtureState("base").id;
      const app = await openState(id, scheme);
      await app.waitFor(selector(id, "branch"));
      const reference = references[scheme];
      expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, reference);
      for (const node of reference.nodes) {
        if (node.testID !== id && node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("displays known plan errors and preserves unknown server text even before the name is loaded", async () => {
    const named = moveFixtureState("plan-waiting").id;
    const waiting = await openState(named);
    await waiting.waitFor(selector(named, "failure"));
    expect(waiting.texts()).toContain(t("machineWork.move.waitingSharedPage"));
    await expectDisabled(waiting, selector(named, "submit"));
    const unnamed = moveFixtureState("unknown-plan-error").id;
    const rejected = await openState(unnamed);
    await rejected.waitFor(selector(unnamed, "failure"));
    expect(rejected.texts()).toContain(moveRejected);
    expect(rejected.count(selector(unnamed, "loading"))).toBe(0);
    expect(rejected.count(selector(unnamed, "submit"))).toBe(0);
  });

  test("uncommitted files without a push requirement keep Move available", async () => {
    const { id } = moveFixtureState("notes-only");
    const app = await openState(id);
    await app.waitFor(selector(id, "file-1"));
    expect(app.texts()).toContain("notes.md");
    expect(app.count(selector(id, "push"))).toBe(0);
    expect(app.enabled(selector(id, "submit"))).toBe(true);
    await app.press(selector(id, "submit"));
    await app.waitFor(selector(id, "moved"));
    expect(probeCount(app, "move:0123456789ab:ses_review::/work/orbit:false")).toBe(1);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { from } = interaction;
      const app = await openState(from);
      await play(app, interaction);
      if (interaction.id.endsWith("-choices") && !interaction.id.endsWith("-submit-choices")) {
        expect(app.accessibility(selector(from, "checkout-1"))?.checked).toBe("false");
        expect(app.accessibility(selector(from, "checkout-2"))?.checked).toBe("true");
        expect(app.accessibility(selector(from, "push"))?.checked).toBe("true");
        expect(app.enabled(selector(from, "submit"))).toBe(true);
        expect(probeCount(app, "move")).toBe(0);
      } else if (interaction.id.endsWith("-hover")) {
        await expectHoverFill(app, reactLight, `${from}-submit`);
      } else if (interaction.id.endsWith("-busy")) {
        for (const part of ["checkout-1", "checkout-2", "push", "close", "submit"]) {
          await expectDisabled(app, selector(from, part));
        }
        expect(app.shows(selector(from))).toBe(true);
        expect(probeCount(app, "move")).toBe(1);
        expect(probeCount(app, "close")).toBe(0);
        expect(probeCount(app, "current-session")).toBe(0);
      } else if (interaction.id.endsWith("-failed-move")) {
        expect(app.texts()).toContain("This session is waiting for an answer to a shared page. Move it after the answer arrives.");
        expect(app.enabled(selector(from, "submit"))).toBe(true);
        expect(probeCount(app, "move")).toBe(1);
        expect(probeCount(app, "close")).toBe(0);
        expect(probeCount(app, "current-session")).toBe(0);
      } else {
        await app.waitFor(selector(from), { state: "gone" });
        expect(probeCount(app, "close")).toBe(1);
        if (interaction.id.endsWith("-submit-choices")) {
          const checkout = moveFixtureState(from).plan?.checkouts[1]?.directory;
          expect(probeCount(app, "move")).toBe(1);
          expect(probeCount(app, `move:0123456789ab:ses_review::${checkout}:true`)).toBe(1);
          expect(probeCount(app, `current-session:ses_moved:${checkout}:true`)).toBe(1);
        } else if (interaction.id.endsWith("-retry-success")) {
          expect(probeCount(app, "move")).toBe(2);
          expect(probeCount(app, "current-session")).toBe(1);
        } else {
          expect(probeCount(app, "move")).toBe(0);
          expect(probeCount(app, "current-session")).toBe(0);
        }
      }
    });
  }

  test("names the dialog, buttons, radio controls and push checkbox", async () => {
    const { id, plan } = moveFixtureState("choices");
    const app = await openState(id);
    await app.waitFor(selector(id, "push"));
    const dialog = app.accessibility("role:dialog[Move session to Workshop]");
    expect(dialog?.role).toBe("dialog");
    expect(dialog?.description).toBe("Review the desktop layout");
    expect(app.accessibility(selector(id, "close"))).toMatchObject({ role: "button", name: "Close" });
    expect(app.accessibility(selector(id, "submit"))).toMatchObject({ role: "button", name: "Move", disabled: true });
    expect(app.count("role:button[Close]")).toBe(2);
    expect(app.accessibility(selector(id, "checkout-1"))).toMatchObject({ role: "radio", name: plan?.checkouts[0]?.directory, checked: "true" });
    expect(app.accessibility(selector(id, "checkout-2"))).toMatchObject({ role: "radio", name: plan?.checkouts[1]?.directory, checked: "false" });
    expect(app.accessibility(selector(id, "push"))).toMatchObject({ role: "checkbox", name: "Push feature/session-transfer to origin first", checked: "false" });
  });

  test("choice labels act once, and unchecking push blocks a move again", async () => {
    const { id } = moveFixtureState("choices");
    const app = await openState(id);
    await app.waitFor(selector(id, "push"));
    await expectDisabled(app, selector(id, "submit"));
    await app.press(selector(id, "checkout-row-2"));
    expect(app.accessibility(selector(id, "checkout-2"))?.checked).toBe("true");
    await app.press(selector(id, "push-row"));
    expect(app.accessibility(selector(id, "push"))?.checked).toBe("true");
    await app.press(selector(id, "push"));
    expect(app.accessibility(selector(id, "push"))?.checked).toBe("false");
    await expectDisabled(app, selector(id, "submit"));
    expect(probeCount(app, "move")).toBe(0);
  });

  for (const [state, text] of [
    ["empty", "Workshop has no copy of example.org/team/orbit. Send the project there first."],
    ["detached", "The session runs on a commit that is not on the remote. Push it from a branch first."],
  ] as const) {
    test(`${state} keeps Move disabled and explains why`, async () => {
      const { id } = moveFixtureState(state);
      const app = await openState(id);
      await app.waitFor(selector(id, "branch"));
      expect(app.texts()).toContain(text);
      if (state === "detached") expect(app.texts()).toContain("01234567");
      expect(app.shows(selector(id, "push"))).toBe(false);
      await expectDisabled(app, selector(id, "submit"));
      expect(probeCount(app, "move")).toBe(0);
    });
  }

  test("loading announces itself; without a machine name there is no Move action", async () => {
    for (const state of ["loading", "unknown-machine"]) {
      const { id } = moveFixtureState(state);
      const app = await openState(id);
      await app.waitFor(selector(id, "loading"));
      expect(app.accessibility(selector(id, "loading"))).toMatchObject({ role: "image", name: "Loading" });
      if (state === "loading") await expectDisabled(app, selector(id, "submit"));
      else expect(app.shows(selector(id, "submit"))).toBe(false);
    }
  });

  for (const [state, text] of [
    ["insecure", "Update OpenChamber on both computers before moving a session."],
    ["plan-error", "The machine could not do it"],
  ] as const) {
    test(`${state} stops loading and announces the error`, async () => {
      const { id } = moveFixtureState(state);
      const app = await openState(id);
      await app.waitFor(selector(id, "failure"));
      expect(app.accessibility(selector(id, "status"))?.name).toBe(text);
      expect(app.shows(selector(id, "loading"))).toBe(false);
      await expectDisabled(app, selector(id, "submit"));
    });
  }

  test("moving back to this computer keeps the source and picks the single checkout", async () => {
    const { id } = moveFixtureState("local");
    const app = await openState(id);
    await app.waitFor(selector(id, "branch"));
    expect(app.texts()).toContain("Move session to This computer");
    expect(probeCount(app, "plan:local:ses_review:0123456789ab")).toBe(1);
    await app.press(selector(id, "submit"));
    await app.waitFor(selector(id, "moved"));
    expect(probeCount(app, "move:local:ses_review:0123456789ab:/work/orbit:false")).toBe(1);
    expect(probeCount(app, "close")).toBe(1);
  });

  test("a narrow dialog keeps the title on one line and the full file list scrollable", async () => {
    const { id } = moveFixtureState("narrow");
    const app = await openState(id);
    const files = selector(id, "files");
    await app.waitFor(files);
    expect(app.layout(selector(id))?.width).toBe(358);
    expect(app.layout(selector(id, "description"))?.height).toBe(18);
    expect(app.layout(files)?.height).toBe(128);
    await app.scroll(files, 240);
    await app.waitUntil(() => app.layout(selector(id, "file-10"))?.clipped === false);
  });

  test("the RTL dialog translates its labels and puts the radio at the right end", async () => {
    const { id } = moveFixtureState("rtl");
    const app = await openState(id);
    const radio = selector(id, "checkout-1");
    const row = selector(id, "checkout-row-1");
    await app.waitFor(radio);
    expect(app.texts()).toContain("إغلاق");
    expect(app.layout(radio)?.x).toBe((app.layout(row)?.x ?? 0) + (app.layout(row)?.width ?? 0) - 14);
  });
});
