import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import {
  ALLOWED_DOMAIN,
  BLOCKED_DOMAINS,
  DOMAIN_ERROR,
  FIRST_DOMAIN,
  READ_ERROR,
  SECOND_DOMAIN,
  SETUP_OUTPUT,
  SETUP_UNIT,
  setupFixtureState,
  SPACE_ID,
  spaceSetupOutputStates,
} from "../../src/ui/space-setup-output.states";
import interactions from "../../units/space-setup-output/interactions.json";
import reactDark from "../../units/space-setup-output/react.dark.layout.json";
import reactLight from "../../units/space-setup-output/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states: { hover: { background: string | null } };
};

const id = (part: string, unit = SETUP_UNIT) => `${unit}-${part}`;
const sel = (testID: string) => `id:${testID}`;
const row = (domain: string, part: string, unit = SETUP_UNIT) => id(`blocked-${domain}-${part}`, unit);
const retryCall = `retry:${SPACE_ID}:setup`;

function showCase(unit: string, colorScheme?: "light" | "dark") {
  return openUnit(SETUP_UNIT, { width: setupFixtureState(unit).width ?? 1280, colorScheme }, { case: unit });
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(sel(step.press));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("hover" in step && step.hover) await app.hover(sel(step.hover));
    if ("waitFor" in step && step.waitFor) await app.waitFor(sel(step.waitFor));
  }
}

describe("SpaceSetupOutputDialog", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`has the React heights, fills, text, and Allow hover in ${scheme}`, async () => {
      const app = await showCase(SETUP_UNIT, scheme);
      const nodes: ReferenceNode[] = reference.nodes;
      for (const testID of [SETUP_UNIT, id("description"), id("output"), id("blocked"), id("retry"), id("close")]) {
        expect(nodes.some((node) => node.testID === testID)).toBe(true);
      }
      const texts = app.texts().join("\n");
      for (const node of nodes) {
        const selector = sel(node.testID);
        const layout = app.layout(selector);
        expect({ id: node.testID, heightMatches: Math.abs((layout?.height ?? -1000) - node.bounds.height) <= 1 }).toEqual({
          id: node.testID, heightMatches: true,
        });
        expect({ id: node.testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }).toEqual({
          id: node.testID, fill: node.background,
        });
        if (node.text) expect(texts).toContain(node.text);
      }
      const hover = interactions.find(({ id: name }) => name === id("hover-allow"));
      if (!hover) throw new Error("Missing Allow hover interaction");
      const allow = row(FIRST_DOMAIN, "allow");
      await play(app, hover.steps);
      expect(app.viewStyle(sel(allow))?.backgroundColor).toBe(nodes.find((node) => node.testID === allow)?.states.hover.background);
      expect(probeCount(app, `allow:${FIRST_DOMAIN}`)).toBe(0);
    });
  }

  test("the dialog and each action have their accessible names", async () => {
    const app = await showCase(SETUP_UNIT);
    expect(app.accessibility("role:dialog")).toMatchObject({
      role: "dialog",
      name: "Setup command failed",
      description: "Documentation works as usual. Ask the agent to fix this, or change the project's setup commands in Settings.",
    });
    for (const [testID, name] of [
      [id("retry"), "Run setup again"],
      [id("close"), "Close"],
      [row(FIRST_DOMAIN, "allow"), "Allow"],
      [row(SECOND_DOMAIN, "allow"), "Allow"],
    ]) {
      expect(app.accessibility(sel(testID))).toMatchObject({ role: "button", name, disabled: false });
    }
    expect(app.count("role:button[Close]")).toBe(2);
    expect(app.count(sel(row(ALLOWED_DOMAIN, "allow")))).toBe(0);
    expect(app.accessibility(sel(row(ALLOWED_DOMAIN, "allowed")))?.name).toBe("Allowed");
    expect(app.texts()).toContain(`$ npm ci\n${SETUP_OUTPUT}`);
    expect(app.texts()).toContain("Command 2 of 3");
  });

  for (const state of spaceSetupOutputStates) {
    test(`renders the ${state.id} case`, async () => {
      const app = await showCase(state.id);
      const part = (name: string) => sel(id(name, state.id));
      if (state.closed) {
        await app.waitFor(part("trigger"));
        expect(app.count("role:dialog")).toBe(0);
        return;
      }
      await app.waitFor(part("close"));
      const text = app.texts().join("\n");
      const answer = state.response === "failed" ? null : state.response;
      const setup = answer?.setup?.state === "failed" ? answer.setup : null;
      expect(app.count(part("output"))).toBe(setup ? 1 : 0);
      expect(app.count(part("command"))).toBe(setup && setup.total > 1 ? 1 : 0);
      expect(app.count(part("empty"))).toBe(setup && !answer?.output ? 1 : 0);
      expect(app.count(part("timeout"))).toBe(setup?.timedOut ? 1 : 0);
      expect(app.count(part("reading"))).toBe(state.response === undefined ? 1 : 0);
      expect(app.count(part("read-error"))).toBe(state.response === "failed" ? 1 : 0);
      expect(app.enabled(part("retry"))).toBe(state.entry?.state === "running" && state.entry.setup?.state !== "running");
      if (state.response === "failed") expect(text).toContain(`Could not read the output: Something went wrong: ${READ_ERROR}`);
      if (state.id === id("missing-program")) expect(text).toContain("Documentation has no pnpm.");
      if (state.id === id("unrecognized-127")) expect(text).toContain("Documentation works as usual.");
      if (setup?.timedOut) expect(text).toContain("Stopped after an hour.");

      const hasDomains = setup && state.journal === "ready" && state.entry?.state === "running" && state.entry.network?.mode === "allowlist";
      expect(app.count(part("blocked"))).toBe(hasDomains ? 1 : 0);
      if (hasDomains) {
        expect(BLOCKED_DOMAINS.map((domain) => text.indexOf(domain)).every((index, at, indices) => index >= 0 && (at === 0 || index > indices[at - 1]))).toBe(true);
      }
      if (state.domainState === "opening") {
        expect(app.count(sel(row(FIRST_DOMAIN, "spinner", state.id)))).toBe(1);
        expect(app.count(sel(row(SECOND_DOMAIN, "spinner", state.id)))).toBe(0);
        for (const domain of [FIRST_DOMAIN, SECOND_DOMAIN]) {
          const allow = sel(row(domain, "allow", state.id));
          expect(app.accessibility(allow)).toMatchObject({ role: "button", name: "Allow", disabled: true });
          await expect(app.press(allow)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `allow:${domain}`)).toBe(0);
        }
      }
      if (state.domainState === "failed") {
        expect(app.accessibility(sel(row(FIRST_DOMAIN, "error", state.id)))?.name).toBe(`Something went wrong: ${DOMAIN_ERROR}`);
        expect(app.count(sel(row(SECOND_DOMAIN, "error", state.id)))).toBe(0);
      }
      if (state.mobile) {
        expect(app.accessibility("role:dialog")?.name).toBe("Команда налаштування не спрацювала");
        expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Закрити", disabled: false });
        expect(app.layout("id:panel-sheet")?.width).toBe(state.width);
        expect(app.layout(part("output"))?.height).toBe(400);
        await app.scroll(part("output"), 180);
      }
      if (state.locale === "ar") {
        expect(app.accessibility("role:dialog")?.name).toBe("فشل أمر الإعداد");
        expect(app.layout(part("retry"))?.x).toBeGreaterThan(app.layout(part("close"))?.x ?? Infinity);
        expect(text).toContain("$ pnpm install\nsh: pnpm: command not found");
      }
    });
  }

  for (const interaction of interactions.filter(({ id: name }) => name !== id("hover-allow"))) {
    test(`plays ${interaction.id}`, async () => {
      const app = await showCase(interaction.from);
      await app.waitFor(sel(id(setupFixtureState(interaction.from).closed ? "trigger" : "close", interaction.from)));
      await play(app, interaction.steps);
      switch (interaction.id) {
        case id("after-allow"):
        case id("after-keyboard-allow"):
          expect(probeCount(app, `allow:${FIRST_DOMAIN}`)).toBe(1);
          expect(app.count(sel(row(FIRST_DOMAIN, "allow")))).toBe(0);
          expect(app.enabled(sel(row(SECOND_DOMAIN, "allow")))).toBe(true);
          expect(probeCount(app, "close")).toBe(0);
          break;
        case id("after-allow-error"):
          expect(probeCount(app, `allow:${SECOND_DOMAIN}`)).toBe(1);
          expect(app.enabled(sel(row(SECOND_DOMAIN, "allow")))).toBe(true);
          expect(app.count(sel(row(FIRST_DOMAIN, "error")))).toBe(0);
          expect(app.accessibility(sel(row(SECOND_DOMAIN, "error")))?.name).toBe(`Something went wrong: ${DOMAIN_ERROR}`);
          break;
        case id("after-reopen"):
          expect(probeCount(app, "open")).toBe(1);
          expect(app.accessibility("role:dialog")?.name).toBe("Setup command failed");
          break;
        case id("after-retry"):
        case id("after-keyboard-retry"):
          expect(app.storage()[PROBE_KEY]?.split("\n")).toEqual(["close", retryCall]);
          await app.waitFor("role:dialog", { state: "gone" });
          break;
        default:
          expect(probeCount(app, "close")).toBe(1);
          expect(probeCount(app, retryCall)).toBe(0);
          await app.waitFor("role:dialog", { state: "gone" });
      }
    });
  }

  test("a disabled retry cannot close or run setup", async () => {
    const unit = id("setup-running");
    const app = await showCase(unit);
    const retry = sel(id("retry", unit));
    expect(app.accessibility(retry)).toMatchObject({ name: "Run setup again", role: "button", disabled: true });
    await expect(app.press(retry)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.count("role:dialog")).toBe(1);
    expect(probeCount(app, retryCall)).toBe(0);
    expect(probeCount(app, "close")).toBe(0);
  });

  for (const unit of [SETUP_UNIT, id("narrow")]) {
    test(`a backdrop press dismisses ${unit} once`, async () => {
      const app = await showCase(unit);
      await app.waitFor(sel(id("close", unit)));
      const backdrop = unit === SETUP_UNIT ? id("backdrop") : "panel-overlay";
      await app.press(sel(backdrop), { position: { x: 8, y: 8 } });
      await app.waitFor("role:dialog", { state: "gone" });
      expect(probeCount(app, "close")).toBe(1);
    });
  }
});
