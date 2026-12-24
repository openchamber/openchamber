import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  accountExportFixtureContents,
  accountExportFixtureFilename,
  accountExportSectionStates,
} from "../../src/ui/account-export-section.states";
import interactions from "../../units/account-export-section/interactions.json";
import reactDark from "../../units/account-export-section/react.dark.layout.json";
import reactLight from "../../units/account-export-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceDump } from "../helpers/reference-a";

const unit = "account-export-section";
const base = `${unit}-base`;
const exportButton = `id:${base}-action`;
const secretsRow = `id:${base}-secrets-row`;
const secretsBox = `id:${base}-secrets-box`;
const pendingButton = `id:${unit}-pending-action`;
const frames = accountExportSectionStates.flat();
const references = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", ReferenceDump>;
const lightReference: ReferenceDump = reactLight;
const failureMessage = "تعذّر على التصدير قراءة كل بيانات الحساب. لم يُحفظ شيء؛ حاول مرة أخرى.";
type Step = { press?: string; hover?: string; key?: string; waitFor?: string };

async function openFixture(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme: scheme });
  await app.waitFor(exportButton);
  return app;
}

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if (step.press !== undefined) await app.press(`id:${step.press}`);
    else if (step.hover !== undefined) await app.hover(`id:${step.hover}`);
    else if (step.key !== undefined) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if (step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("AccountExportSection", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React heights, fills and text in each frame (${scheme})`, async () => {
      const app = await openFixture(scheme);
      const reference = references[scheme];
      const ids = frames.flatMap(({ id, secretsAllowed }) => [
        id,
        `${id}-description`,
        `${id}-action`,
        ...(secretsAllowed ? [`${id}-secrets-row`, `${id}-secrets-box`] : []),
      ]);
      for (const id of ids) {
        expect(reference.nodes.filter((node: { testID: string }) => node.testID === id)).toHaveLength(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, reference, ids);
      expect(reference.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
      expectReactTexts(app, reference.nodes);
    });

    test(`uses the React outline hover fill (${scheme})`, async () => {
      const app = await openFixture(scheme);
      await expectHoverFill(app, references[scheme], `${base}-action`);
    });
  }

  test("names the export button and row, exposes a separate checkbox, and omits the option when forbidden", async () => {
    const app = await openFixture();
    expect(app.accessibility(exportButton)).toMatchObject({ role: "button", name: "تصدير", disabled: false });
    expect(app.accessibility(secretsRow)).toMatchObject({ role: "button", pressed: "false", disabled: false });
    expect(app.accessibility(secretsRow)?.name).toContain("تضمين الأسرار");
    expect(app.accessibility(secretsRow)?.name).toContain("تدخل مفاتيح API والرموز ومفاتيح SSH إلى الأرشيف دون تشفير.");
    expect(app.accessibility(secretsBox)).toMatchObject({ role: "checkbox", name: "", checked: "false", disabled: false });
    expect(app.accessibility(`id:${unit}-no-secrets-secrets-row`)).toBeNull();
    expect(app.accessibility(`id:${unit}-no-secrets-action`)).toMatchObject({ role: "button", name: "تصدير" });
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openFixture();
      const { id, from, steps } = interaction;
      const action = `id:${from}-action`;
      const isKeyboardToggle = id === `${unit}-keyboard-row` || id === `${unit}-keyboard-box`;

      if (isKeyboardToggle) {
        await play(app, steps.slice(0, -1));
        expect(app.accessibility(secretsBox)?.checked).toBe(id === `${unit}-keyboard-row` ? "true" : "false");
        await play(app, steps.slice(-1));
        expect(app.accessibility(secretsBox)?.checked).toBe(id === `${unit}-keyboard-row` ? "false" : "true");
        return;
      }

      await play(app, steps);

      if (id === `${unit}-selected` || id === `${unit}-check-box-press`) {
        expect(app.accessibility(secretsBox)?.checked).toBe("true");
        expect(app.accessibility(secretsRow)?.pressed).toBe("true");
        expect(probeCount(app, `${from}:export:true`)).toBe(0);
        return;
      }
      if (id === `${unit}-export-hover` || id === `${unit}-export-focus`) {
        const node = lightReference.nodes.find((entry) => entry.testID === `${base}-action`);
        expect(node?.states?.hover?.background).toBeTruthy();
        expectReactBox({ id: `${base}-action`, hover: app.viewStyle(action)?.backgroundColor ?? null }, {
          id: `${base}-action`, hover: node?.states?.hover?.background,
        });
        expect(probeCount(app, `${from}:export:false`)).toBe(0);
        return;
      }

      const includeSecrets = id === `${unit}-success`;
      const exportCall = `${from}:export:${includeSecrets}`;
      const saveCall = `${from}:save:${accountExportFixtureFilename}:${accountExportFixtureContents}`;
      await app.waitUntil(() => probeCount(app, exportCall) === 1);
      expect(probeCount(app, `${from}:export:${!includeSecrets}`)).toBe(0);

      if (id === `${unit}-busy`) {
        expect(app.accessibility(pendingButton)).toMatchObject({ role: "button", name: "تصدير", disabled: true });
        expect(app.enabled(`id:${from}-secrets-box`)).toBe(true);
        await app.press(`id:${from}-secrets-row`);
        expect(app.accessibility(`id:${from}-secrets-box`)?.checked).toBe("true");
        await expect(app.press(pendingButton)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, exportCall)).toBe(1);
        expect(probeCount(app, `${from}:export:true`)).toBe(0);
        expect(probeCount(app, saveCall)).toBe(0);
        expect(app.count("id:toast-1")).toBe(0);
        return;
      }

      expect(app.enabled(action)).toBe(true);
      if (id === `${unit}-export-failed` || id === `${unit}-export-sync-off`) {
        const message = id === `${unit}-export-sync-off`
          ? "يعمل التصدير على جهاز يزامن مع هذا الحساب."
          : failureMessage;
        expect(app.accessibility("id:toast-1")?.name).toContain(message);
        expect(probeCount(app, saveCall)).toBe(0);
        await app.press(action);
        await app.waitUntil(() => probeCount(app, exportCall) === 2);
      } else {
        expect(app.accessibility("id:toast-1")?.name).toContain("تم تنزيل التصدير");
        await app.waitUntil(() => probeCount(app, saveCall) === 1);
      }
    });
  }

  for (const [save, attempts] of [["fail", 1], ["absent", 0]] as const) {
    test(`shows the export failure and releases the button when the native save is ${save}`, async () => {
      const app = await openUnit(unit, {}, { save });
      await app.waitFor(exportButton);
      await app.press(exportButton);
      await app.waitFor("id:toast-1");
      expect(app.accessibility("id:toast-1")?.name).toBe(failureMessage);
      expect(app.enabled(exportButton)).toBe(true);
      expect(probeCount(app, `${base}:export:false`)).toBe(attempts);
      expect(probeCount(app, `${base}:save:${accountExportFixtureFilename}:${accountExportFixtureContents}`)).toBe(attempts);
    });
  }
});
