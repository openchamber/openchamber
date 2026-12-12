import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { stashDialogStates } from "../../src/ui/stash-dialog.states";
import interactions from "../../units/stash-dialog/interactions.json";
import reactDark from "../../units/stash-dialog/react.dark.layout.json";
import reactLight from "../../units/stash-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

type StashReferenceNode = ReferenceNode & { text?: string | null };
type InteractionStep = { press?: string; hover?: string; waitFor?: string; key?: string };

const REFERENCE = { light: reactLight, dark: reactDark };
const BASE = "stash-dialog";
const dialogPart = (id: string, part: string) => `id:${id}-${part}`;

async function play(app: App, steps: InteractionStep[]) {
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    else if (step.hover) await app.hover(`id:${step.hover}`);
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if (step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("StashDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the fixture keeps React's height, fill and text in ${scheme}`, async () => {
      const nodes: StashReferenceNode[] = REFERENCE[scheme].nodes;
      expect(nodes.some((node) => node.testID === BASE)).toBe(true);
      for (const { id } of stashDialogStates) {
        const parts = nodes.filter((node) => node.testID === id || node.testID.startsWith(`${id}-`)
          && !stashDialogStates.some((other) => other.id !== id && node.testID.startsWith(`${other.id}-`)));
        if (parts.length === 0) continue;
        const app = await openUnit(id, { colorScheme: scheme });
        await app.waitFor(`id:${parts[0].testID}`);
        expectHeightsAndFills(app, { nodes: parts });
        const texts = app.texts();
        for (const node of parts) {
          if (node.text) {
            const expected = node.text.trim();
            expect(texts.some((text) => text.includes(expected)) || app.accessibility(`label:${expected}`) !== null).toBe(true);
          }
        }
      }
    });
  }

  for (const { id, locale, props } of stashDialogStates) {
    test(`${id} starts in its declared visual state`, async () => {
      const app = await openUnit(id);
      if (!props.open) {
        expect(app.shows(`id:${id}`)).toBe(false);
        expect(app.accessibility(dialogPart(id, "open"))).toMatchObject({ role: "button", name: "Uncommitted Changes" });
        return;
      }
      await app.waitFor(dialogPart(id, "confirm"));
      expect(app.accessibility(dialogPart(id, "restore"))?.checked).toBe(String(props.defaultRestoreAfter ?? true));
      expect(app.shows(dialogPart(id, "step-3"))).toBe(props.defaultRestoreAfter !== false);
      expect(app.enabled(dialogPart(id, "confirm"))).toBe(!props.processing);
      expect(app.texts().some((text) => text.includes(props.targetBranch))).toBe(true);
      if (props.availableWidth) expect(app.layout(`id:${id}`)?.width).toBe(props.availableWidth - 32);
      if (locale === "ar") expect(app.accessibility("role:dialog")?.name).toBe("تغييرات غير مودعة");
    });
  }

  test("names the dialog and all its controls", async () => {
    const app = await openUnit(BASE);
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Uncommitted Changes",
      description: "Stash your local changes before starting the merge.",
    });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
    expect(app.accessibility(dialogPart(BASE, "cancel"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(dialogPart(BASE, "confirm"))).toMatchObject({ role: "button", name: "Merge" });
    expect(app.accessibility(dialogPart(BASE, "restore"))).toMatchObject({
      role: "checkbox",
      name: "Restore stashed changes after operation",
      checked: "true",
    });
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(from);
      await play(app, steps);
      const checkbox = dialogPart(from, "restore");
      const restoreStep = dialogPart(from, "step-3");
      const confirms = () => probeCount(app, `${from}:confirm`);
      const closes = () => probeCount(app, `${from}:close`);

      switch (id) {
        case "stash-dialog-after-open":
          expect(probeCount(app, `${from}:open`)).toBe(1);
          expect(app.accessibility(checkbox)?.checked).toBe("true");
          break;
        case "stash-dialog-after-checkbox":
        case "stash-dialog-after-label":
        case "stash-dialog-after-space":
          expect(app.accessibility(checkbox)?.checked).toBe("false");
          expect(app.shows(restoreStep)).toBe(false);
          expect(confirms()).toBe(0);
          break;
        case "stash-dialog-after-cancel":
        case "stash-dialog-after-escape":
          expect(closes()).toBe(1);
          expect(confirms()).toBe(0);
          break;
        case "stash-dialog-after-confirm":
        case "stash-dialog-after-keyboard-confirm":
        case "stash-dialog-after-confirm-unchecked":
          expect(confirms()).toBe(1);
          expect(closes()).toBe(1);
          expect(probeCount(app, `${from}:${id.endsWith("-unchecked") ? "without-restore" : "with-restore"}`)).toBe(1);
          break;
        case "stash-dialog-processing-after-press":
          expect(confirms()).toBe(1);
          expect(closes()).toBe(0);
          expect(app.accessibility(dialogPart(from, "confirm"))).toMatchObject({ name: "Processing...", disabled: true });
          break;
        case "stash-dialog-after-error":
          expect(app.texts()).toContain("Operation Failed");
          expect(app.enabled(dialogPart(from, "confirm"))).toBe(true);
          expect(confirms()).toBe(1);
          expect(closes()).toBe(0);
          break;
        case "stash-dialog-after-retry":
          expect(confirms()).toBe(2);
          expect(closes()).toBe(1);
          break;
        case "stash-dialog-confirm-hover":
          await expectHoverFill(app, REFERENCE.light, `${from}-confirm`);
          break;
      }
    });
  }

  test("processing ignores disabled controls, the restore label and all dismissals", async () => {
    const id = "stash-dialog-pending-ready";
    const app = await openUnit(id);
    const confirm = dialogPart(id, "confirm");
    const checkbox = dialogPart(id, "restore");
    await app.press(confirm);
    for (const control of [confirm, checkbox, dialogPart(id, "cancel")]) {
      expect(app.accessibility(control)?.disabled).toBe(true);
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await app.press(dialogPart(id, "restore-label"));
    await app.press("label:Close");
    await app.press(dialogPart(id, "backdrop"), { position: { x: 8, y: 8 } });
    await app.keyboard.press("escape");
    expect(app.accessibility(checkbox)?.checked).toBe("true");
    expect(probeCount(app, `${id}:confirm`)).toBe(1);
    expect(probeCount(app, `${id}:close`)).toBe(0);
  });

  test("a close and a backdrop press each dismiss once without resetting the option", async () => {
    const app = await openUnit(BASE);
    await app.press(dialogPart(BASE, "restore"));
    await app.press("label:Close");
    await app.waitFor(dialogPart(BASE, "open"));
    expect(probeCount(app, `${BASE}:close`)).toBe(1);
    await app.press(dialogPart(BASE, "open"));
    expect(app.accessibility(dialogPart(BASE, "restore"))?.checked).toBe("false");
    await app.press(dialogPart(BASE, "backdrop"), { position: { x: 8, y: 8 } });
    expect(probeCount(app, `${BASE}:close`)).toBe(2);
    expect(probeCount(app, `${BASE}:confirm`)).toBe(0);
  });
});
