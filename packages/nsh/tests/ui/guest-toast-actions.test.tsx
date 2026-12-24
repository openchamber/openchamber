import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { guestToastActionsStates } from "../../src/ui/guest-toast-actions.states";
import interactions from "../../units/guest-toast-actions/interactions.json";
import reactDark from "../../units/guest-toast-actions/react.dark.layout.json";
import reactLight from "../../units/guest-toast-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = "guest-toast-actions";
const selector = (part: string) => `id:${prefix}-${part}`;

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(prefix, { colorScheme });
  await app.waitFor(selector("base-copy"));
  return app;
}

describe("GuestToastActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's fixture heights, fills and text in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      const texts = app.texts();
      for (const node of react.nodes) {
        const id = node.testID;
        const query = `id:${id}`;
        expectReactBox({ id, height: app.layout(query)?.height, fill: app.viewStyle(query)?.backgroundColor ?? null }, {
          id, height: node.bounds.height, fill: node.background,
        });
        if (node.text) expect(texts).toContain(node.text);
      }
    });
  }

  test("exposes exactly the requested buttons with localized names, including copy for an empty string", async () => {
    const app = await openFixture();
    for (const { id, props } of guestToastActionsStates) {
      const copy = app.accessibility(`id:${id}-frame >> id:${id}-copy`);
      const dismiss = app.accessibility(`id:${id}-frame >> id:${id}-dismiss`);
      if (props.copyText === undefined) expect(copy).toBeNull();
      else expect(copy).toMatchObject({ role: "button", name: "Copiar" });
      if (!props.dismiss) expect(dismiss).toBeNull();
      else expect(dismiss).toMatchObject({ role: "button", name: "Aceptar" });
    }
    await app.press(selector("empty-copy-copy"));
    expect(probeCount(app, `${prefix}-empty-copy:exact-payload`)).toBe(1);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture();
      const base = app.viewStyle(selector("base-copy"))?.backgroundColor;
      const dismiss = app.viewStyle(selector("base-dismiss"))?.backgroundColor;

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
      }

      switch (id) {
        case `${prefix}-copied`:
        case `${prefix}-keyboard-copy`:
          await app.waitUntil(() => app.accessibility(selector("base-copy"))?.name === "Copiado");
          expect(probeCount(app, `${prefix}-base:copy`)).toBe(1);
          expect(probeCount(app, `${prefix}-base:exact-payload`)).toBe(1);
          expect(probeCount(app, `${prefix}-base:dismiss`)).toBe(0);
          expect(app.shows(selector("base-dismiss"))).toBe(true);
          await app.press(selector("base-dismiss"));
          expect(probeCount(app, `${prefix}-base:dismiss`)).toBe(1);
          expect(app.shows(selector("base"))).toBe(false);
          break;
        case `${prefix}-copying`: {
          const copy = selector("pending-copy");
          expect(app.accessibility(copy)).toMatchObject({ role: "button", name: "Copiar", disabled: true });
          expect(app.enabled(copy)).toBe(false);
          expect(app.viewStyle(copy)?.opacity).toBe(0.5);
          await expect(app.press(copy)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${prefix}-pending:copy`)).toBe(1);
          expect(app.enabled(selector("pending-dismiss"))).toBe(true);
          break;
        }
        case `${prefix}-failed`:
        case `${prefix}-failed-rtl`: {
          const state = id.endsWith("-rtl") ? "rtl" : "narrow";
          expect(app.texts()).toContain("No se pudo copiar");
          expect(app.enabled(selector(`${state}-copy`))).toBe(true);
          expect(app.enabled(selector(`${state}-dismiss`))).toBe(true);
          expect(probeCount(app, `${prefix}-${state}:copy`)).toBe(1);
          expect(probeCount(app, `${prefix}-${state}:dismiss`)).toBe(0);
          break;
        }
        case `${prefix}-retried`:
          await app.waitUntil(() => app.accessibility(selector("narrow-copy"))?.name === "Copiado");
          expect(app.shows(selector("narrow-failure"))).toBe(false);
          expect(probeCount(app, `${prefix}-narrow:copy`)).toBe(2);
          expect(probeCount(app, `${prefix}-narrow:exact-payload`)).toBe(2);
          expect(probeCount(app, `${prefix}-narrow:dismiss`)).toBe(0);
          break;
        case `${prefix}-dismissed`:
          expect(probeCount(app, `${prefix}-dismiss-only:dismiss`)).toBe(1);
          expect(app.shows(selector("dismiss-only"))).toBe(false);
          break;
        case `${prefix}-keyboard-dismiss`:
          expect(probeCount(app, `${prefix}-base:dismiss`)).toBe(1);
          expect(probeCount(app, `${prefix}-base:copy`)).toBe(0);
          expect(app.shows(selector("base"))).toBe(false);
          break;
        case `${prefix}-copy-hover`:
          expect(app.viewStyle(selector("base-copy"))?.backgroundColor).not.toBe(base);
          break;
        case `${prefix}-dismiss-hover`:
        case `${prefix}-keyboard-focus`:
          expect(app.viewStyle(selector("base-dismiss"))?.backgroundColor).not.toBe(dismiss);
          break;
        default:
          throw new Error(`No behavior assertion for ${id}`);
      }
    });
  }

  test("a locale change updates both buttons without losing the copied state", async () => {
    const app = await openFixture();
    await app.press(selector("base-copy"));
    await app.waitUntil(() => app.accessibility(selector("base-copy"))?.name === "Copiado");
    await app.host.send("guest-toast-actions:show-uk");
    await app.waitUntil(() => app.accessibility(selector("base-copy"))?.name === "Скопійовано");
    expect(app.accessibility(selector("base-dismiss"))?.name).toBe("Гаразд");
    await app.press(selector("base-dismiss"));
    expect(probeCount(app, `${prefix}-base:copy`)).toBe(1);
    expect(probeCount(app, `${prefix}-base:dismiss`)).toBe(1);
  });
});
