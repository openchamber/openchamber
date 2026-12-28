import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SUBAGENT_FIXTURE_NOW, SUBAGENT_FIXTURE_TOOLTIP, subagentStatusRowStates } from "../../src/ui/subagent-status-row.states";
import reactDark from "../../units/subagent-status-row/react.dark.layout.json";
import reactLight from "../../units/subagent-status-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "subagent-status-row";
const row = (state: string) => `id:${UNIT}-${state}`;
const part = (state: string, name: string) => `${row(state)}-${name}`;
const text = (state: string, value: string) => `${row(state)} >> text:${value}`;

async function openRowFixture(locale: "en" | "uk" = "en", scheme: "light" | "dark" = "light", liveClock = false) {
  const app = await openUnit(UNIT, { platform: "linux", colorScheme: scheme, clock: { time: SUBAGENT_FIXTURE_NOW } }, { locale, liveClock: String(liveClock) });
  await app.waitFor(row("done"));
  return app;
}

function expectOpen(app: App, state: string, sessionId: string, count: number) {
  expect(probeCount(app, `${UNIT}-${state}:open:${sessionId}`)).toBe(count);
}

describe("SubagentStatusRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every React row, icon and visible value has its height and fill in ${scheme}`, async () => {
      const app = await openRowFixture("uk", scheme);
      for (const state of subagentStatusRowStates) {
        const { id, look } = state;
        const suffixes = ["", `-icon-${look.icon}`];
        if (state.row.tokens > 0) suffixes.push("-tokens");
        if (state.row.cost > 0) suffixes.push("-cost");
        if (state.contextTokens) suffixes.push("-context");
        if (state.timed && !state.row.blocked && !state.row.asked) suffixes.push("-timer");
        for (const suffix of suffixes) {
          const testID = id + suffix;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React did not render ${testID}`);
          expect(app.count(`id:${testID}`)).toBe(1);
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's stable localized text", async () => {
    const app = await openRowFixture("uk");
    const stable = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text.trim()] : []);
    expect(stable.length).toBeGreaterThan(0);
    const texts = app.texts().map((value) => value.trim());
    for (const value of stable) expect(texts).toContain(value);
    expect(app.shows(text("resting", "Сабагент"))).toBe(true);
    expect(app.shows(text("blocked", "потребує дозволу"))).toBe(true);
    expect(app.shows(text("rtl", "راجع التغييرات"))).toBe(true);
  });

  test("renders unknown, cached, running, retrying, failed and settled rows", async () => {
    const app = await openRowFixture();
    const states = [
      ["resting", "time", "Subagent"],
      ["cached", "time", "Cached"],
      ["busy", "record-circle", "explore"],
      ["retry", "record-circle", "Rate limited · Retrying (attempt 2)"],
      ["failed", "close-circle", "0s"],
      ["done", "checkbox-circle", "3m 0s"],
      ["background", "record-circle", "explore"],
    ] as const;
    for (const [state, icon, value] of states) {
      expect(app.shows(part(state, `icon-${icon}`))).toBe(true);
      expect(app.shows(text(state, value))).toBe(true);
    }
    expect(app.count(part("cached", "cost"))).toBe(0);
    expect(app.count(part("cached", "tokens"))).toBe(0);
    expect(app.shows(text("busy", "Search Files evaluate"))).toBe(false);
    expect(app.shows(text("background", "Silent for 3m 20s"))).toBe(false);
    expect(app.shows(text("silent", "Silent for 3m 20s"))).toBe(true);
    expect(app.shows(text("timed", "Search Files evaluate · 20s · explore"))).toBe(true);
  });

  test("uses the title, duration, subtree cost and supplied token total in the finished row", async () => {
    const app = await openRowFixture();
    expect(app.shows(text("done", "Review the diff"))).toBe(true);
    expect(app.shows(text("done", "build"))).toBe(true);
    expect(app.texts().map((value) => value.trim())).toContain("· Claude Opus / high");
    expect(app.shows(text("done", "3m 0s"))).toBe(true);
    for (const [name, value] of [["tokens", "117.9K"], ["cost", "$0.42"]] as const) {
      expect(app.shows(part("done", name))).toBe(true);
      expect(app.shows(text("done", value))).toBe(true);
    }
    expect(app.shows(text("done", "2.3M"))).toBe(false);
    expect(app.shows(text("done", SUBAGENT_FIXTURE_TOOLTIP))).toBe(false);
    expect(app.viewStyle(row("detached"))?.opacity).toBe(0.5);
  });

  test("permission and question outrank an observed start and keep context visible", async () => {
    const app = await openRowFixture("en", "light", true);
    expect(app.shows(text("blocked", "needs permission"))).toBe(true);
    expect(app.shows(text("blocked", "asked a question"))).toBe(false);
    expect(app.shows(text("asked", "asked a question"))).toBe(true);
    for (const state of ["blocked", "asked", "busy", "done"]) expect(app.count(part(state, "timer"))).toBe(0);
    expect(app.accessibility(part("timed", "timer"))?.name).toBe("Active for 1m 23s");
    for (const [state, percent] of [["timed", 40], ["blocked", 50], ["asked", 98]] as const) {
      expect(app.shows(text(state, `${percent}%`))).toBe(true);
      expect(app.accessibility(part(state, "context"))?.name).toBe(`Context ${percent}% full`);
    }
    await app.clock?.runFor(1000);
    expect(app.accessibility(part("timed", "timer"))?.name).toBe("Active for 1m 24s");
  });

  test("only actionable rows expose a named, enabled button and a controlled expanded state", async () => {
    const app = await openRowFixture();
    expect(app.accessibility("role:button[Open Review the diff. Done]")).toMatchObject({ role: "button", name: "Open Review the diff. Done", expanded: false, disabled: false });
    expect(app.accessibility("role:button[Open Edit the config. needs permission]")).toMatchObject({ role: "button", name: "Open Edit the config. needs permission", disabled: false });
    expect(app.accessibility("role:button[Open Explore the sync layer. Done]")).toMatchObject({ role: "button", name: "Open Explore the sync layer. Done", expanded: true, disabled: false });
    expect(app.count("role:button")).toBe(3);
    expect(app.count("role:button[Open Cached]")).toBe(0);
    expect(app.count("role:button[Open Identify the worker]")).toBe(0);
  });

  test("a press opens the named child once", async () => {
    const app = await openRowFixture();
    await app.press(row("done"));
    expectOpen(app, "done", "ses_done", 1);
    expectOpen(app, "blocked", "ses_blocked", 0);
    expect(app.accessibility("role:button[Open Review the diff. Done]")?.expanded).toBe(true);
  });

  test("Tab focuses the first row; Enter and Space open its child without moving focus", async () => {
    const app = await openRowFixture();
    await app.keyboard.press("tab");
    await app.waitFor(part("done", "tooltip-report"));
    expectOpen(app, "done", "ses_done", 0);
    await app.keyboard.press("return");
    expectOpen(app, "done", "ses_done", 1);
    expect(app.accessibility("role:button[Open Review the diff. Done]")?.expanded).toBe(true);
    await app.keyboard.press("space");
    expectOpen(app, "done", "ses_done", 2);
    expect(app.accessibility("role:button[Open Review the diff. Done]")?.expanded).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expectOpen(app, "blocked", "ses_blocked", 1);
    expectOpen(app, "done", "ses_done", 2);
    await app.keyboard.press("tab");
    await app.waitFor(part("identity", "tooltip-identity"));
    await app.keyboard.press("return");
    await app.keyboard.press("space");
    expectOpen(app, "identity", "ses_identity", 0);
    expectOpen(app, "blocked", "ses_blocked", 1);
  });

  test("hover reveals identity and the finished report; Escape dismisses it without a press", async () => {
    const app = await openRowFixture();
    await app.hover(row("done"));
    expect(app.shows(part("done", "tooltip-report"))).toBe(false);
    await app.waitFor(part("done", "tooltip-report"));
    expect(app.texts()).toContain(SUBAGENT_FIXTURE_TOOLTIP);
    expect(app.texts()).toContain("build · Claude Opus / high");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(part("done", "tooltip-report")));
    expectOpen(app, "done", "ses_done", 0);
    await app.hover(row("identity"));
    await app.waitFor(part("identity", "tooltip-identity"));
    expect(app.shows(part("identity", "tooltip-report"))).toBe(false);
    expect(app.texts()).not.toContain("Unfinished report");
  });

  test("a long model name ends before the duration on the agent's line", async () => {
    const app = await openRowFixture();
    for (const state of ["long", "narrow"]) {
      const [agent, model, elapsed] = ["agent", "model", "elapsed"].map((name) => app.layout(part(state, name)));
      if (!agent || !model || !elapsed) throw new Error(`${state} is not laid out`);
      expect(model.width).toBeGreaterThan(0);
      expect(model.x + model.width).toBeLessThanOrEqual(elapsed.x);
      expect([model.y, elapsed.y]).toEqual([agent.y, agent.y]);
    }
  });
});
