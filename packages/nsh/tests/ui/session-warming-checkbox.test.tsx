import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionWarmingCheckboxStates } from "../../src/ui/session-warming-checkbox.states";
import interactions from "../../units/session-warming-checkbox/interactions.json";
import reactDark from "../../units/session-warming-checkbox/react.dark.layout.json";
import reactLight from "../../units/session-warming-checkbox/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "session-warming-checkbox";
const off = `${unit}-off`;
const on = `${unit}-on`;
const label = "Garder les sessions inactives au chaud";
const infoLabel = "Plus d’informations";
// React's fixture names the popup `X-tooltip`; the shared hint names it `X-info-popup`.
const selector = (id: string) => `id:${infoHintID(id).replace(/-tooltip$/, "-info-popup")}`;
const checked = (app: App, id: string) => app.accessibility(selector(`${id}-checkbox`))?.checked;
const writeCount = (app: App, id: string, value: boolean) => probeCount(app, `${id}:save:${value}`);

async function openFixture() {
  const app = await openUnit(unit);
  await app.waitUntil(() => app.texts().includes(label));
  return app;
}

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press !== undefined) {
      const target = selector(step.press);
      if (app.accessibility(target)?.disabled) {
        await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      } else {
        await app.press(target);
      }
    } else if ("hover" in step && step.hover !== undefined) {
      await app.hover(selector(step.hover));
    } else if ("key" in step && step.key !== undefined) {
      await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    } else if ("waitFor" in step && step.waitFor !== undefined) {
      await app.waitFor(selector(step.waitFor));
    }
  }
}

describe("SessionWarmingCheckbox", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row and control has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.texts().includes(label));
      const { nodes }: { nodes: ReferenceNode[] } = react;
      const ids = sessionWarmingCheckboxStates.flatMap(({ id, read }) => [
        `${id}-frame`, id, `${id}-checkbox`, `${id}-info`,
        ...(read === "on" ? [`${id}-checkbox-mark`] : []),
      ]);
      for (const id of ids) expect(nodes.some((node) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, {
        nodes: nodes.map((node) => ({ ...node, testID: infoHintID(node.testID) })),
      }, ids.map(infoHintID));
      await expectHoverFill(app, { nodes }, `${off}-checkbox`);
    });
  }

  test("shows the translated labels and mirrors the RTL row", async () => {
    const app = await openFixture();
    const texts = app.texts();
    expect(texts).toContain(label);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);

    const x = (id: string) => app.layout(selector(id))?.x ?? Number.NaN;
    expect(x(`${on}-checkbox`)).toBeLessThan(x(`${on}-info`));
    expect(x(`${unit}-rtl-checkbox`)).toBeGreaterThan(x(`${unit}-rtl-info`));
  });

  test("exposes the row, checkbox, and separately named info button in every state", async () => {
    const app = await openFixture();
    for (const { id, read } of sessionWarmingCheckboxStates) {
      const disabled = read === "pending" || read === "error";
      const state = String(read === "on");
      const row = app.accessibility(selector(id));
      expect(row).toMatchObject({ role: "button", disabled, pressed: state });
      expect(row?.name).toContain(label);
      expect(app.accessibility(selector(`${id}-checkbox`))).toMatchObject({
        role: "checkbox", name: "", disabled, checked: state,
      });
      expect(app.accessibility(selector(`${id}-info`))).toMatchObject({
        role: "button", name: infoLabel, disabled: false, expanded: false,
      });
    }
  });

  for (const interaction of interactions) {
    const { id, from, steps } = interaction;
    test(id, async () => {
      const app = await openFixture();
      const tooltip = selector(`${from}-tooltip`);
      if (id === `${unit}-box-keys`) {
        await play(app, steps.slice(0, -1));
        expect(checked(app, from)).toBe("false");
        expect(writeCount(app, from, true)).toBe(0);
        await play(app, steps.slice(-1));
      } else {
        await play(app, steps);
      }

      switch (id) {
        case `${unit}-row-press`:
        case `${unit}-row-enter`:
        case `${unit}-row-space`:
        case `${unit}-box-keys`:
          expect(checked(app, from)).toBe("true");
          expect(writeCount(app, from, true)).toBe(1);
          expect(writeCount(app, from, false)).toBe(0);
          break;
        case `${unit}-box-press`:
          expect(checked(app, from)).toBe("false");
          expect(writeCount(app, from, false)).toBe(1);
          expect(writeCount(app, from, true)).toBe(0);
          break;
        case `${unit}-box-hover`:
          expect(checked(app, from)).toBe("false");
          expect(writeCount(app, from, true)).toBe(0);
          break;
        case `${unit}-disabled-press`:
          expect(checked(app, from)).toBe("false");
          expect(writeCount(app, from, true)).toBe(0);
          expect(writeCount(app, from, false)).toBe(0);
          break;
        case `${unit}-info-press`:
        case `${unit}-info-hover`:
          expect(app.shows(tooltip)).toBe(true);
          expect(app.accessibility(selector(`${from}-info`))?.expanded).toBe(true);
          expect(app.texts().some((text) => text.includes("Chaque requête envoie tout le contexte de la session"))).toBe(true);
          expect(writeCount(app, from, true)).toBe(0);
          break;
        case `${unit}-info-escape`:
        case `${unit}-info-enter`:
        case `${unit}-info-outside`:
          await app.waitFor(tooltip, { state: "gone" });
          expect(app.accessibility(selector(`${from}-info`))?.expanded).toBe(false);
          expect(writeCount(app, from, true)).toBe(0);
          if (id === `${unit}-info-outside`) {
            expect(checked(app, on)).toBe("false");
            expect(writeCount(app, on, false)).toBe(1);
          }
          break;
        case `${unit}-save-rollback`:
          await app.waitUntil(() => checked(app, from) === "false" && writeCount(app, from, true) === 1);
          expect(writeCount(app, from, false)).toBe(0);
          break;
        default:
          throw new Error(`Missing behavior assertions for ${id}`);
      }
    });
  }

  test("a failed older write leaves the latest choice checked", async () => {
    const app = await openUnit(unit, { clock: {} }, { delayFirstSave: "true" });
    const id = `${unit}-save-error`;
    await app.press(selector(id));
    expect(checked(app, id)).toBe("true");
    await app.press(selector(id));
    expect(checked(app, id)).toBe("false");
    await app.press(selector(id));
    await app.clock?.runFor(1000);
    expect(checked(app, id)).toBe("true");
    expect(writeCount(app, id, true)).toBe(2);
    expect(writeCount(app, id, false)).toBe(1);
  });
});
