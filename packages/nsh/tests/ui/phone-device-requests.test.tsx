import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { phoneDeviceRequestsChoices, phoneDeviceRequestsCode, phoneDeviceRequestsStates } from "../../src/ui/phone-device-requests.states";
import interactions from "../../units/phone-device-requests/interactions.json";
import reactDark from "../../units/phone-device-requests/react.dark.layout.json";
import reactLight from "../../units/phone-device-requests/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "phone-device-requests";
const base = `${unit}-base-laptop`;
const busy = `${unit}-busy-held`;
const choices = `${unit}-rtl-choices`;
const title = "Пристрої, які просять додати";
const wrongCode = "Код не збігається. Перевірте його на новому пристрої.";
const states = phoneDeviceRequestsStates.flat();

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

async function openFixture(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme: scheme });
  await app.waitFor(`id:${base}`);
  return app;
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("PhoneDeviceRequests", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`uses React's visibility, height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id, shown } of states) {
        // The test host lists no view without height.
        expect(app.count(`id:${id}-frame`)).toBe(shown.length === 0 ? 0 : 1);
        if (shown.length === 0) {
          expect(nodes.find((node) => node.testID === `${id}-frame`)?.bounds.height).toBe(0);
          expect(nodes.some((node) => node.testID === id)).toBe(false);
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        for (const target of [id, ...shown.map((row) => `${id}-${row}`)]) {
          const expected = nodes.find((node) => node.testID === target);
          expect(expected).toBeDefined();
          expect(app.count(`id:${target}`)).toBe(1);
          expectReactBox({ id: target, height: app.layout(`id:${target}`)?.height }, { id: target, height: expected?.bounds.height });
          expectReactBox({ id: target, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
            id: target, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows the translated title and the first eligible account's requests in order", async () => {
    const app = await openFixture();
    const texts = app.texts();
    const nodes: ReferenceNode[] = reactLight.nodes;
    expect(nodes.some((node) => node.text === title)).toBe(true);
    expect(texts.filter((text) => text === title)).toHaveLength(states.filter((state) => state.shown.length > 0).length);
    expect(texts.join("\n")).toContain("Ноутбук із майстерні на другому поверсі");
    expect(texts.join("\n")).toContain("Додати Новий пристрій до акаунта?");
    expect(texts.join("\n")).not.toContain("Skipped");
    const unnamed = app.layout(`id:${unit}-multiple-unnamed`);
    const waiting = app.layout(`id:${unit}-multiple-waiting`);
    expect(unnamed).not.toBeNull();
    expect(waiting?.y).toBeGreaterThan(unnamed?.y ?? Infinity);
  });

  test("names the code field and every action, and disables actions without submitting", async () => {
    const app = await openFixture();
    expect(app.count(`id:${base}-code >> label:Код, показаний на ThinkPad`)).toBe(1);
    for (const [id, name, disabled] of [
      [`${base}-approve`, "Підтвердити", true],
      [`${base}-scan`, "Сканувати його QR", false],
      [`${base}-match`, "Звірити коди", false],
      [`${base}-deny`, "Відхилити", false],
      [`${busy}-approve`, "Підтвердити", true],
      [`${busy}-scan`, "Сканувати його QR", true],
      [`${busy}-match`, "Звірити коди", true],
      [`${busy}-deny`, "Відхилити", true],
      [`${choices}-none`, "Жоден із цих", false],
    ] as const) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name, disabled });
      if (disabled) await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    for (const [index, choice] of phoneDeviceRequestsChoices.entries()) {
      expect(app.accessibility(`id:${choices}-choice-${index}`)).toMatchObject({
        role: "button", name: `${choice.slice(0, 3)} ${choice.slice(3)}`, disabled: false,
      });
    }
    for (const name of ["approve:laptop:", "approve:held:", "scan:held", "match:held", "deny:held"]) {
      expect(probeCount(app, name)).toBe(0);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture();
      expect(app.count(`id:${from}`)).toBe(1);
      await play(app, steps);
      switch (id) {
        case `${unit}-approve-error`:
        case `${unit}-approve-click`:
          expect(probeCount(app, `approve:laptop:${phoneDeviceRequestsCode}`)).toBe(1);
          expect(app.value(`id:${base}-code`)).toBe(phoneDeviceRequestsCode);
          expect(app.texts()).toContain(wrongCode);
          break;
        case `${unit}-scan-keyboard`:
          expect(probeCount(app, "scan:laptop")).toBe(1);
          expect(probeCount(app, "approve:laptop:A")).toBe(0);
          break;
        case `${unit}-match-hover`:
          expect(app.viewStyle(`id:${base}-match`)?.backgroundColor).toBeDefined();
          expect(probeCount(app, "match:laptop")).toBe(0);
          break;
        case `${unit}-started-match`:
          expect(probeCount(app, "match:laptop")).toBe(1);
          expect(app.count(`id:${base}-match`)).toBe(0);
          expect(app.count(`id:${base}-deny`)).toBe(1);
          break;
        case `${unit}-denied-first`:
          expect(probeCount(app, "deny:unnamed")).toBe(1);
          expect(app.count(`id:${from}-unnamed`)).toBe(0);
          expect(app.count(`id:${from}-waiting`)).toBe(1);
          break;
        case `${unit}-picked-choice`:
          expect(probeCount(app, "choice:choices:123456")).toBe(1);
          expect(app.count(`id:${from}`)).toBe(0);
          break;
        case `${unit}-denied-choice`:
          expect(probeCount(app, "deny:choices")).toBe(1);
          expect(app.count(`id:${from}`)).toBe(0);
          break;
        default:
          throw new Error(`No behavior assertion for ${id}`);
      }
    });
  }
});
