import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { browserAuthPromptStates } from "../../src/ui/browser-auth-prompt.states";
import interactions from "../../units/browser-auth-prompt/interactions.json";
import reactDark from "../../units/browser-auth-prompt/react.dark.layout.json";
import reactLight from "../../units/browser-auth-prompt/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "browser-auth-prompt";
const BASE = `${UNIT}-base`;
const NARROW = `${UNIT}-narrow`;
const IDLE = `${UNIT}-idle`;
const selector = (id: string) => `id:${id}`;

function premultipliedFill(fill: string | null) {
  if (fill === null) return null;
  const alpha = fill.length === 9 ? Number.parseInt(fill.slice(7, 9), 16) : 255;
  const rgb = [1, 3, 5].map((start) => Math.round(Number.parseInt(fill.slice(start, start + 2), 16) * alpha / 255));
  return [...rgb, alpha];
}

async function openPrompt(state?: string) {
  const app = await openUnit(UNIT, {}, state ? { state, locale: "en" } : { locale: "en" });
  await app.waitFor(selector(`${state ?? BASE}-frame`));
  return app;
}

function expectAnswer(app: App, state: string, outcome: string) {
  expect(probeCount(app, `${state}:answer`)).toBe(1);
  expect(probeCount(app, `${state}:${outcome}`)).toBe(1);
  expect(app.shows(selector(`${state}-dialog`))).toBe(false);
}

describe("BrowserAuthPrompt", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor(selector(`${BASE}-sign-in`));
      for (const { id, props } of browserAuthPromptStates) {
        expect(app.shows(selector(id))).toBe(Boolean(props.request));
        const parts = [`${id}-frame`, id, `${id}-dialog`, `${id}-username`, `${id}-password`, `${id}-cancel`, `${id}-sign-in`];
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) continue;
          const height = app.layout(selector(part))?.height;
          expect(height).toBeDefined();
          expectReactBox({ id: expected?.testID, height: height }, { id: expected?.testID, height: expected.bounds.height });
          const fill = app.viewStyle(selector(part))?.backgroundColor ?? null;
          expect(premultipliedFill(fill)).toEqual(premultipliedFill(expected.background));
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor(selector(`${BASE}-sign-in`));
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  test("names the dialog, heading, both fields and both enabled buttons", async () => {
    const app = await openPrompt(BASE);
    const title = "Sign in to localhost:4747";
    for (const [part, role, name] of [
      ["dialog", "dialog", title],
      ["title", "header", title],
      ["cancel", "button", "Cancel"],
      ["sign-in", "button", "Sign in"],
    ]) {
      expect(app.accessibility(selector(`${BASE}-${part}`))).toMatchObject({ role, name });
    }
    expect(app.accessibility("label:Username")?.name).toBe("Username");
    expect(app.accessibility("label:Password")).toMatchObject({ role: "textbox", name: "Password" });
    for (const part of ["username", "password", "cancel", "sign-in"]) {
      expect(app.enabled(selector(`${BASE}-${part}`))).toBe(true);
    }
    expect(app.shows(selector(`${BASE}-retry`))).toBe(false);
  });

  test("shows a retry alert and leaves the challenge open when its backdrop is pressed", async () => {
    const app = await openPrompt(NARROW);
    expect(app.accessibility(selector(`${NARROW}-retry`))).toMatchObject({
      role: "alert", name: "Wrong username or password",
    });
    await app.press(selector(NARROW), { position: { x: 4, y: 4 } });
    expect(app.shows(selector(`${NARROW}-dialog`))).toBe(true);
    expect(probeCount(app, `${NARROW}:answer`)).toBe(0);
    await app.keyboard.press("escape");
    expectAnswer(app, NARROW, "cancelled");
  });

  test("only the tab with a challenge shows it, and withdrawing it on navigation removes its controls", async () => {
    const app = await openPrompt();
    expect(app.shows(selector(`${IDLE}-dialog`))).toBe(false);
    expect(app.shows(selector(`${BASE}-dialog`))).toBe(true);
    await app.host.send("browser-auth-prompt:navigate");
    await expect(app.press(selector(`${BASE}-sign-in`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${BASE}:answer`)).toBe(0);
    expect(app.shows(selector(`${NARROW}-dialog`))).toBe(true);
  });

  test("a replacement guest challenge starts blank and receives only one answer", async () => {
    const app = await openPrompt(BASE);
    await app.type(selector(`${BASE}-username`), "lab");
    await app.type(selector(`${BASE}-password`), "example");
    await app.host.send("browser-auth-prompt:replace");
    expect(app.accessibility(selector(`${BASE}-dialog`))?.name).toBe("Sign in to localhost:4749");
    expect(app.value(selector(`${BASE}-username`))).toBe("");
    await app.press(selector(`${BASE}-sign-in`));
    expectAnswer(app, BASE, "submitted-empty");
  });

  const outcomes = new Map([
    [`${UNIT}-submitted`, "submitted-typed-values"],
    [`${UNIT}-cancelled`, "cancelled"],
    [`${UNIT}-escaped`, "cancelled"],
    [`${UNIT}-enter`, "submitted-typed-values"],
  ]);
  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openPrompt(from);
      for (const step of steps) {
        if ("type" in step && step.type !== undefined) await app.type(selector(step.type), step.text);
        else if ("press" in step && step.press !== undefined) await app.press(selector(step.press));
        else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        else if ("hover" in step) {
          const target = selector(step.hover);
          const fill = app.viewStyle(target)?.backgroundColor;
          await app.hover(target);
          expect(app.viewStyle(target)?.backgroundColor).not.toBe(fill);
        }
      }
      const outcome = outcomes.get(id);
      if (outcome) expectAnswer(app, from, outcome);
      else if (id === `${UNIT}-password-focused`) {
        await app.keyboard.press("tab");
        await app.keyboard.press("enter");
        expectAnswer(app, from, "cancelled");
      } else {
        expect(app.shows(selector(`${from}-dialog`))).toBe(true);
        expect(probeCount(app, `${from}:answer`)).toBe(0);
      }
    });
  }
});
