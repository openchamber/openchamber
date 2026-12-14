import { describe, expect, test } from "nsh/test";

import { mobileSessionStateBadgesStates } from "../../src/ui/mobile-session-state-badges.states";
import interactions from "../../units/mobile-session-state-badges/interactions.json";
import reactDark from "../../units/mobile-session-state-badges/react.dark.layout.json";
import reactLight from "../../units/mobile-session-state-badges/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "mobile-session-state-badges";
const kinds = ["permission", "form"] as const;
const labels = {
  en: {
    pending: { permission: "Permission required", form: "Pending question" },
    buttons: {
      permission: "Permission required. Opens the session that asks",
      form: "Pending question. Opens the session that asks",
    },
  },
  ar: {
    pending: { permission: "مطلوب إذن", form: "سؤال بانتظار الرد" },
    buttons: {
      permission: "مطلوب إذن. يفتح الجلسة التي تطلب ذلك",
      form: "سؤال بانتظار الرد. يفتح الجلسة التي تطلب ذلك",
    },
  },
};

describe("Mobile session state badges", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expectHeightsAndFills(app, reference);
      for (const kind of kinds) await expectHoverFill(app, reference, `${unit}-buttons-rtl-${kind}`);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("draws a glyph for each goal status and skips missing or invalid goals", async () => {
    const app = await openUnit(unit);
    for (const status of ["active", "paused", "blocked", "budgetLimited", "complete"]) {
      expect(app.shows(`id:${unit}-goal-${status}-glyph`)).toBe(true);
    }
    for (const state of ["none", "invalid"]) {
      expect(app.count(`id:${unit}-goal-${state}-glyph`)).toBe(0);
    }
  });

  for (const locale of ["en", "ar"] as const) {
    test(`names the pending indicators and buttons in ${locale}`, async () => {
      const app = await openUnit(unit, {}, { locale });
      await app.waitUntil(() => app.accessibility(`id:${unit}-buttons-rtl-permission`)?.name === labels[locale].buttons.permission);
      for (const { id, kind, props } of mobileSessionStateBadgesStates) {
        if (kind === "goal") continue;
        for (const request of kinds) {
          const selector = `id:${id}-${request}`;
          const shown = request === "permission" ? props.hasPermission : props.hasForm;
          if (!shown) {
            expect(app.count(selector)).toBe(0);
            continue;
          }
          const node = app.accessibility(selector);
          expect(node?.name).toBe(labels[locale][kind][request]);
          if (kind === "buttons") expect(node).toMatchObject({ role: "button", disabled: false });
        }
      }
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          for (const kind of kinds) {
            const name = `${from}-opened-${kind}`;
            expect(probeCount(app, name)).toBe(name === step.waitFor ? 1 : 0);
          }
        }
      }
      expect(probeCount(app, `${from}-row`)).toBe(0);
    });
  }

  test("a single badge opens its own request and a row without requests has no badge to press", async () => {
    const app = await openUnit(unit);
    for (const kind of kinds) {
      const row = `${unit}-buttons-${kind}`;
      await app.press(`id:${row}-${kind}`);
      expect(probeCount(app, `${row}-opened-${kind}`)).toBe(1);
      expect(probeCount(app, `${row}-row`)).toBe(0);
    }
    const empty = `${unit}-buttons-none`;
    for (const kind of kinds) {
      await expect(app.press(`id:${empty}-${kind}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, `${empty}-opened-${kind}`)).toBe(0);
    }
    await app.press(`id:${empty}`);
    expect(probeCount(app, `${empty}-row`)).toBe(1);
  });
});
