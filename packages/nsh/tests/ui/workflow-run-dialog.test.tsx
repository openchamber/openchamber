import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { WORKFLOW_RUN_FAILURE, workflowRunDialogState, workflowRunDialogStates } from "../../src/ui/workflow-run-dialog.states";
import invalidDark from "../../units/workflow-run-dialog-choice-invalid/react.dark.layout.json";
import invalidLight from "../../units/workflow-run-dialog-choice-invalid/react.light.layout.json";
import emptyDark from "../../units/workflow-run-dialog-empty-args/react.dark.layout.json";
import emptyLight from "../../units/workflow-run-dialog-empty-args/react.light.layout.json";
import longDark from "../../units/workflow-run-dialog-long/react.dark.layout.json";
import longLight from "../../units/workflow-run-dialog-long/react.light.layout.json";
import narrowDark from "../../units/workflow-run-dialog-narrow/react.dark.layout.json";
import narrowLight from "../../units/workflow-run-dialog-narrow/react.light.layout.json";
import noArgsDark from "../../units/workflow-run-dialog-no-args/react.dark.layout.json";
import noArgsLight from "../../units/workflow-run-dialog-no-args/react.light.layout.json";
import oneFieldDark from "../../units/workflow-run-dialog-one-field/react.dark.layout.json";
import oneFieldLight from "../../units/workflow-run-dialog-one-field/react.light.layout.json";
import pendingDark from "../../units/workflow-run-dialog-pending/react.dark.layout.json";
import pendingLight from "../../units/workflow-run-dialog-pending/react.light.layout.json";
import refusedDark from "../../units/workflow-run-dialog-refused/react.dark.layout.json";
import refusedLight from "../../units/workflow-run-dialog-refused/react.light.layout.json";
import rtlDark from "../../units/workflow-run-dialog-rtl/react.dark.layout.json";
import rtlLight from "../../units/workflow-run-dialog-rtl/react.light.layout.json";
import textareaDark from "../../units/workflow-run-dialog-textarea-first/react.dark.layout.json";
import textareaLight from "../../units/workflow-run-dialog-textarea-first/react.light.layout.json";
import interactions from "../../units/workflow-run-dialog/interactions.json";
import reactDark from "../../units/workflow-run-dialog/react.dark.layout.json";
import reactLight from "../../units/workflow-run-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const ID = "workflow-run-dialog";
const EMPTY = `${ID}-empty-args`;
const CHOICE = `${ID}-choice-invalid`;
const NO_ARGS = `${ID}-no-args`;
const PENDING = `${ID}-pending`;
const REFUSED = `${ID}-refused`;
const PARTS = ["popup", "header", "title", "description", "footer", "cancel", "confirm", "close"];
type LayoutReference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };
const references = new Map<string, readonly [LayoutReference, LayoutReference]>([
  [ID, [reactLight, reactDark]],
  [EMPTY, [emptyLight, emptyDark]],
  [CHOICE, [invalidLight, invalidDark]],
  [NO_ARGS, [noArgsLight, noArgsDark]],
  [PENDING, [pendingLight, pendingDark]],
  [REFUSED, [refusedLight, refusedDark]],
  [`${ID}-long`, [longLight, longDark]],
  [`${ID}-narrow`, [narrowLight, narrowDark]],
  [`${ID}-one-field`, [oneFieldLight, oneFieldDark]],
  [`${ID}-rtl`, [rtlLight, rtlDark]],
  [`${ID}-textarea-first`, [textareaLight, textareaDark]],
]);

const control = (name: string, id = ID) => `${id}-arg-${name}-control`;
const runs = (app: App, id: string) => {
  const prefix = `${id}:run:`;
  return (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix)).map((call) => {
    const args = call.slice(prefix.length);
    return args === "undefined" ? undefined : JSON.parse(args);
  });
};

async function play(suffix: string) {
  const interaction = interactions.find(({ id }) => id === `${ID}-${suffix}`);
  if (!interaction) throw new Error(`Missing interaction ${suffix}`);
  const app = await openUnit(interaction.from, { ...workflowRunDialogState(interaction.from).frame, colorScheme: "light" });
  await app.waitFor(`id:${interaction.from}-popup`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else throw new Error(`Unknown interaction step: ${JSON.stringify(step)}`);
  }
  return app;
}

describe("WorkflowRunDialog", () => {
  for (const { id, frame, title, notes, spec } of workflowRunDialogStates) {
    for (const [index, scheme] of (["light", "dark"] as const).entries()) {
      test(`${id} has React's dialog boxes, fills and text in ${scheme}`, async () => {
        const app = await openUnit(id, { ...frame, colorScheme: scheme });
        await app.waitFor(`id:${id}-popup`);
        const reference = references.get(id)?.[index];
        if (!reference) throw new Error(`Missing ${scheme} reference for ${id}`);
        const hasForm = spec !== null && Object.keys(spec).length > 0;
        const parts = hasForm ? [...PARTS, "form"] : PARTS;
        const texts = app.texts();
        for (const part of [...parts, ...notes.map((_, i) => `note-${i}`)]) {
          const testID = `${id}-${part}`;
          const node = reference.nodes.find((entry) => entry.testID === testID);
          if (!node) throw new Error(`React did not capture ${testID} in ${scheme}`);
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: node.bounds.height });
          expectReactBox({ testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { testID, fill: node.background });
          if (part === "title" || part === "cancel" || part === "confirm" || part.startsWith("note-")) {
            expect(node.text).toBeTruthy();
            expect(texts).toContain(node.text);
          }
        }
        if (!hasForm) {
          expect(reference.nodes.some((node) => node.testID === `${id}-form`)).toBe(false);
          expect(app.count(`id:${id}-form`)).toBe(0);
        }
        expect(app.accessibility("role:dialog")?.name).toBe(title);
      });
    }
  }

  test("the modal and all controls expose their React names, roles and enabled states", async () => {
    const app = await openUnit(ID);
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Run audit-routes",
      description: "Runs the saved file as it is now. The report goes to this session.",
    });
    const args = [
      ["release", "textbox", "release Tag to build from"],
      ["attempts", "textbox", "attempts optional How many times a failed agent retries"],
      ["budget", "textbox", "budget optional"],
      ["dryRun", "switch", "dryRun Report what would change without writing files"],
      ["channel", "combobox", "channel optional"],
      ["summary", "textbox", "summary optional What the run should look at first"],
      ["paths", "textbox", "paths optional"],
      ["pulls", "textbox", "pulls optional"],
    ];
    for (const [arg, role, name] of args) {
      // A field reports no role in a headless run; the browser gives it the textbox role. Only a field has a value.
      if (role === "textbox") expect(app.value(`label:${name}`)).not.toBeNull();
      else expect(app.accessibility(`label:${name}`)?.role).toBe(role);
      expect(app.accessibility(`label:${name}`)).toMatchObject({ name, disabled: false });
      expect(app.count(`id:${control(arg)}`)).toBe(1);
    }
    for (const [part, name] of [["close", "Close"], ["cancel", "Cancel"], ["confirm", "Run"]]) {
      expect(app.accessibility(`id:${ID}-${part}`)).toMatchObject({ role: "button", name, disabled: false });
    }
    for (const arg of ["summary", "paths"]) {
      expect(app.accessibility(`id:${control(arg)}-resize`)).toMatchObject({ name: "Resize textarea", disabled: false });
    }
    expect(app.texts().filter((text) => text === "optional")).toHaveLength(6);
  });

  test("Arabic uses the translated actions and field labels", async () => {
    const id = `${ID}-rtl`;
    const app = await openUnit(id);
    await app.waitFor(`id:${id}-popup`);
    expect(app.accessibility(`id:${id}-confirm`)?.name).toBe("تشغيل");
    expect(app.accessibility(`id:${id}-close`)?.name).toBe("إغلاق");
    expect(app.texts()).toContain("اختياري");
  });

  test("Run submits the declared values from the previous run and spec once, then closes", async () => {
    const app = await openUnit(ID);
    expect(app.value("label:release Tag to build from")).toBe("v1.4.0");
    expect(app.value("label:attempts optional How many times a failed agent retries")).toBe("3");
    expect(app.value(`id:${control("paths")}-field`)).toBe("src/a.ts\nsrc/b.ts");
    expect(app.value("label:pulls optional")).toBe("12, 15");
    expect(app.accessibility(`id:${control("dryRun")}`)?.checked).toBe("true");
    expect(app.texts()).toContain("beta");
    await app.press(`id:${ID}-confirm`);
    await app.waitFor(`id:${ID}-reopen`);
    expect(runs(app, ID)).toEqual([{
      release: "v1.4.0",
      attempts: 3,
      dryRun: true,
      channel: "beta",
      paths: ["src/a.ts", "src/b.ts"],
      pulls: [12, 15],
    }]);
    expect(probeCount(app, `${ID}:onClose`)).toBe(1);
    expect(app.count(`id:${ID}-popup`)).toBe(0);
  });

  for (const [suffix, id, message] of [
    ["empty-args-required", EMPTY, "Fill in release."],
    ["empty-args-integer", EMPTY, "attempts takes a whole number."],
    ["empty-args-number", EMPTY, "budget takes a number."],
    ["choice-invalid-error", CHOICE, "Pick one of the listed values for channel."],
  ]) {
    test(`${message} leaves the request open without running it`, async () => {
      const app = await play(suffix);
      expect(app.texts()).toContain(message);
      expect(runs(app, id)).toEqual([]);
      expect(probeCount(app, `${id}:onClose`)).toBe(0);
    });
  }

  test("switch press and Space each toggle the boolean into the submitted arguments", async () => {
    const empty = await play("switch-on");
    expect(empty.accessibility(`id:${control("dryRun", EMPTY)}`)?.checked).toBe("true");
    await empty.type(`id:${control("release", EMPTY)}`, "v2");
    await empty.press(`id:${EMPTY}-confirm`);
    expect(runs(empty, EMPTY)).toEqual([{ release: "v2", attempts: 3, dryRun: true, channel: "beta" }]);

    const filled = await play("switch-key");
    expect(filled.accessibility(`id:${control("dryRun")}`)?.checked).toBe("false");
    await filled.press(`id:${ID}-confirm`);
    expect(runs(filled, ID)).toEqual([{
      release: "v1.4.0", attempts: 3, dryRun: false, channel: "beta", paths: ["src/a.ts", "src/b.ts"], pulls: [12, 15],
    }]);
  });

  test("press opens the choice list with named options and Escape returns to the trigger", async () => {
    const opened = await play("choice-open");
    expect(opened.accessibility(`id:${control("channel")}`)?.expanded).toBe(true);
    for (const name of ["stable", "beta", "nightly"]) {
      expect(opened.accessibility(`role:option[${name}]`)).toMatchObject({ name, disabled: false, selected: name === "beta" });
    }
    const escaped = await play("choice-escape");
    expect(escaped.accessibility(`id:${control("channel")}`)?.expanded).toBe(false);
    expect(escaped.texts()).toContain("beta");
    await escaped.keyboard.press("arrowdown");
    expect(escaped.accessibility(`id:${control("channel")}`)?.expanded).toBe(true);
  });

  test("choosing an option by pointer or keys commits its value", async () => {
    const pointer = await play("choice-press");
    expect(pointer.texts()).toContain("stable");
    expect(pointer.accessibility(`id:${control("channel")}`)?.expanded).toBe(false);
    await pointer.press(`id:${ID}-confirm`);
    expect(runs(pointer, ID)).toEqual([{
      release: "v1.4.0", attempts: 3, dryRun: true, channel: "stable", paths: ["src/a.ts", "src/b.ts"], pulls: [12, 15],
    }]);

    const initial = await openUnit(CHOICE);
    expect(initial.texts()).toContain("retired");
    expect(initial.texts()).not.toContain("preview");
    const keyboard = await play("choice-key");
    expect(keyboard.texts()).toContain("nightly");
    await keyboard.press(`id:${CHOICE}-confirm`);
    expect(runs(keyboard, CHOICE)).toEqual([{ channel: "nightly" }]);
  });

  test("opens at the first editable field and Return only submits from a sole single-line input", async () => {
    const multi = await play("input-autofocus");
    expect(multi.value("label:release Tag to build from")).toBe("v");
    expect(runs(multi, EMPTY)).toEqual([]);

    const text = await play("textarea-newline");
    const multiline = `${ID}-textarea-first`;
    expect(text.value(`id:${control("summary", multiline)}-field`)).toBe("a\nb");
    expect(runs(text, multiline)).toEqual([]);
    await text.press(`id:${multiline}-confirm`);
    expect(runs(text, multiline)).toEqual([{ summary: "a\nb" }]);

    const single = await play("implicit-submit");
    expect(runs(single, `${ID}-one-field`)).toEqual([{ prs: [4, 7] }]);
    expect(probeCount(single, `${ID}-one-field:onClose`)).toBe(1);
  });

  test("the textarea's translated resize handle can grow the field", async () => {
    const id = `${ID}-textarea-first`;
    const app = await openUnit(id);
    const field = `id:${control("summary", id)}`;
    const before = app.layout(field)?.height;
    expect(before).toBe(124);
    await app.drag(`${field}-resize`, { y: 40 });
    expect(app.layout(field)?.height).toBe(164);
  });

  test("the form scrolls independently of the footer at half the window height", async () => {
    const app = await openUnit(ID);
    const form = `id:${ID}-form`;
    const footer = `id:${ID}-footer`;
    const channel = `id:${ID}-arg-channel`;
    const channelTop = app.layout(channel)?.y;
    const footerTop = app.layout(footer)?.y;
    expect(app.layout(form)?.height).toBe(400);
    await app.scroll(form, 120);
    expect(app.layout(channel)?.y).toBeLessThan(channelTop ?? 0);
    expect(app.layout(footer)?.y).toBe(footerTop);
  });

  test("Run with an empty spec sends undefined, and the footer buttons take keyboard activation", async () => {
    const cancel = await play("cancel-key");
    expect(runs(cancel, NO_ARGS)).toEqual([]);
    expect(probeCount(cancel, `${NO_ARGS}:onClose`)).toBe(1);

    const run = await play("confirm-key");
    expect(runs(run, NO_ARGS)).toEqual([undefined]);
    expect(probeCount(run, `${NO_ARGS}:onClose`)).toBe(1);
  });

  test("pending disables the footer, leaving the ignored close control enabled", async () => {
    const app = await play("pending-busy");
    for (const action of ["cancel", "confirm"]) {
      expect(app.accessibility(`id:${PENDING}-${action}`)?.disabled).toBe(true);
      await expect(app.press(`id:${PENDING}-${action}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.accessibility(`id:${PENDING}-close`)?.disabled).toBe(false);
    expect(app.accessibility("label:budget optional")?.disabled).toBe(false);
    expect(app.value("label:budget optional")).toBe("4.5");
    await app.press(`id:${PENDING}-backdrop`, { position: { x: 8, y: 8 } });
    expect(app.shows(`id:${PENDING}-popup`)).toBe(true);
    expect(probeCount(app, `${PENDING}:onClose`)).toBe(0);
    expect(runs(app, PENDING)).toEqual([{ release: "v1.4.0" }]);
  });

  test("a refusal shows the server's message, keeps the draft and allows retry", async () => {
    const app = await play("refused-error");
    expect(app.texts()).toContain(WORKFLOW_RUN_FAILURE);
    for (const action of ["cancel", "confirm"]) {
      expect(app.accessibility(`id:${REFUSED}-${action}`)?.disabled).toBe(false);
    }
    expect(app.value("label:release Tag to build from")).toBe("v9.9.9");
    expect(probeCount(app, `${REFUSED}:onClose`)).toBe(0);
    const args = { release: "v9.9.9", attempts: 3, dryRun: false, channel: "beta" };
    expect(runs(app, REFUSED)).toEqual([args]);
    await app.press(`id:${REFUSED}-confirm`);
    await app.waitFor(`id:${REFUSED}-error`);
    expect(runs(app, REFUSED)).toEqual([args, args]);
  });

  test("a phone shows the dialog as a sheet on the bottom edge across the whole width", async () => {
    const app = await openUnit(ID, { width: 390, height: 844 }, { layout: "phone" });
    await app.waitFor(`id:${ID}-popup`);
    const popup = app.layout(`id:${ID}-popup`);
    if (!popup) throw new Error("The dialog has no box");
    expect([popup.x, popup.width, popup.y + popup.height]).toEqual([0, 390, 844]);
    await app.press(`id:${ID}-cancel`);
    expect(probeCount(app, `${ID}:onClose`)).toBe(1);
    expect(runs(app, ID)).toEqual([]);
  });

  test("a tablet window up to 768 wide keeps the centred card", async () => {
    const app = await openUnit(ID, { width: 744, height: 1133 }, { layout: "phone" });
    await app.waitFor(`id:${ID}-popup`);
    const popup = app.layout(`id:${ID}-popup`);
    if (!popup) throw new Error("The dialog has no box");
    expect([popup.x, popup.width]).toEqual([148, 448]);
    expect(popup.y + popup.height).toBeLessThan(1000);
  });

  test("the sheet keeps its buttons above the home indicator", async () => {
    const app = await openUnit(ID, { platform: "ios", width: 390, height: 844, safeArea: { bottom: 34 } });
    await app.waitFor(`id:${ID}-popup`);
    const footer = app.layout(`id:${ID}-footer`);
    if (!footer) throw new Error("The dialog has no footer");
    expect(footer.y + footer.height).toBe(844 - 16 - 12);
  });

  test("Escape, close button and backdrop each dismiss without running", async () => {
    const backdrop = await openUnit(ID);
    await backdrop.press(`id:${ID}-backdrop`, { position: { x: 8, y: 8 } });
    for (const app of [await play("escape"), await play("close"), backdrop]) {
      expect(app.count(`id:${ID}-popup`)).toBe(0);
      expect(probeCount(app, `${ID}:onClose`)).toBe(1);
      expect(runs(app, ID)).toEqual([]);
    }
    const keyboard = await play("close-key");
    expect(runs(keyboard, NO_ARGS)).toEqual([]);
    expect(probeCount(keyboard, `${NO_ARGS}:onClose`)).toBe(1);
  });

  test("opening a new request clears the old draft and validation error", async () => {
    const app = await play("request-reset");
    expect(app.count(`id:${EMPTY}-error`)).toBe(0);
    expect(app.value("label:release Tag to build from")).toBe("");
    expect(app.value("label:attempts optional How many times a failed agent retries")).toBe("3");
    expect(probeCount(app, `${EMPTY}:onClose`)).toBe(1);
  });

  test("hover paints the Run button as in React without running it", async () => {
    const app = await play("confirm-hover");
    const fill = referenceState(reactLight, `${ID}-confirm`, "hover");
    expect(fill).not.toBeNull();
    expectReactBox({ id: `${ID}-confirm`, hover: app.viewStyle(`id:${ID}-confirm`)?.backgroundColor ?? null }, { id: `${ID}-confirm`, hover: fill });
    expect(runs(app, ID)).toEqual([]);
  });
});
