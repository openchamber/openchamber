import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { warmingToggleId, workStatusWarmingToggleStates } from "../../src/ui/work-status-warming-toggle.states";
import interactions from "../../units/work-status-warming-toggle/interactions.json";
import reactDark from "../../units/work-status-warming-toggle/react.dark.layout.json";
import reactLight from "../../units/work-status-warming-toggle/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "work-status-warming-toggle";
const byId = (id: string) => `id:${id}`;
const button = (name: string) => byId(warmingToggleId(name));
const tip = (name: string) => button(`${name}-tooltip`);
const turnOn = "Diese Sitzung warm halten";
const turnOff = "Diese Sitzung nicht mehr warm halten";
const off = "Wird nicht warm gehalten. Schalte es ein, damit der Kontext nach jeder Antwort im Cache bleibt.";
const expired = "Die Stunde ist um. Nach der nächsten Antwort wird wieder warm gehalten.";
const tooltipTexts = new Map([
  ["hover-narrow", off],
  ["hover-waiting", "Wird warm gehalten, sobald die Antwort fertig ist"],
  ["hover-remaining", "Noch 3:00 warm gehalten"],
  ["hover-expired", expired],
  ["tab", off],
]);

async function fixture(params: Record<string, string> = {}) {
  const app = await openUnit(unit, { platform: "linux", clock: {} }, params);
  await app.waitFor(button("off-frame"));
  return app;
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(byId(step.press));
    else if ("hover" in step && step.hover) await app.hover(byId(step.hover));
    else if ("waitFor" in step && step.waitFor) await app.waitFor(byId(step.waitFor));
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
  await app.clock?.runFor(300);
}

function expectToggle(app: App, name: string, warm: boolean) {
  expect(app.accessibility(button(name))).toMatchObject({ role: "button", name: warm ? turnOff : turnOn, pressed: String(warm) });
}

describe("WorkStatusWarmingToggle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(button("off-frame"));
      expectReferenceBoxes(app, react);
      for (const { id } of workStatusWarmingToggleStates) {
        expect(app.count(byId(id))).toBe(Number(react.nodes.some((node: { testID: string }) => node.testID === id)));
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await fixture();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("visible buttons say what they do and whether warming is on", async () => {
    const app = await fixture();
    for (const name of ["off", "narrow", "rtl"]) expectToggle(app, name, false);
    for (const name of ["waiting", "remaining", "expired", "failure"]) expectToggle(app, name, true);
  });

  test("disabled warming has no press target; missing context, isolated spaces and child sessions hide it too", async () => {
    const app = await fixture();
    for (const name of ["no-session", "no-directory", "unsupported", "child"]) {
      expect(app.count(button(name))).toBe(0);
    }

    const disabled = await fixture({ disabled: "true" });
    expect(disabled.count(button("off"))).toBe(0);
    await expect(disabled.press(button("off"))).rejects.toThrow();
    expect(probeCount(disabled, `${warmingToggleId("off")}:off:/workspace:true`)).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    const scenario = id.slice(unit.length + 1);
    const row = from.slice(unit.length + 1);
    test(scenario, async () => {
      const app = await fixture();
      await play(app, steps);
      const text = tooltipTexts.get(scenario);
      if (text) {
        expect(app.shows(tip(row))).toBe(true);
        expect(app.texts()).toContain(text);
        expect(app.accessibility(button(row))?.description).toBe(text);
        return;
      }
      expect(app.shows(tip(row))).toBe(false);
      if (scenario === "escape") {
        expectToggle(app, row, false);
        expect(probeCount(app, `${from}:${row}:/workspace:true`)).toBe(0);
        return;
      }
      const next = scenario !== "press-off";
      expectToggle(app, row, next);
      expect(probeCount(app, `${from}:${row}:/workspace:${next}`)).toBe(1);
      expect(probeCount(app, `${from}:parent`)).toBe(0);
    });
  }

  test("hover waits before showing the hint; pressing it hides the hint and toggles once", async () => {
    const app = await fixture();
    await app.hover(button("off"));
    await app.clock?.runFor(250);
    expect(app.shows(tip("off"))).toBe(false);
    await app.waitFor(tip("off"));
    await app.press(button("off"));
    await app.clock?.runFor(300);
    expect(app.shows(tip("off"))).toBe(false);
    expectToggle(app, "off", true);
    expect(probeCount(app, `${warmingToggleId("off")}:off:/workspace:true`)).toBe(1);
  });

  test("a failed request keeps the previous value and reports the error", async () => {
    const app = await fixture();
    await app.press(button("failure"));
    await app.waitUntil(() => app.texts().includes("Warmhalten konnte für diese Sitzung nicht geändert werden"));
    expectToggle(app, "failure", true);
    expect(probeCount(app, `${warmingToggleId("failure")}:failure:/workspace:false`)).toBe(1);
  });

  test("the open tooltip counts down and expires without clearing the selected state", async () => {
    const app = await fixture({ liveClock: "true" });
    await app.hover(button("remaining"));
    await app.waitFor(tip("remaining"));
    expect(app.texts()).toContain("Noch 0:02 warm gehalten");
    await app.waitUntil(() => app.texts().includes("Noch 0:01 warm gehalten"));
    await app.waitUntil(() => app.texts().includes(expired));
    expect(app.shows(tip("remaining"))).toBe(true);
    expectToggle(app, "remaining", true);
  });

  test("a tap toggles warming once without opening the tooltip", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.waitFor(button("off-frame"));
    await app.press(button("off"));
    expectToggle(app, "off", true);
    expect(app.shows(tip("off"))).toBe(false);
    expect(probeCount(app, `${warmingToggleId("off")}:off:/workspace:true`)).toBe(1);
  });
});
