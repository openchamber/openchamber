import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { mcpOAuthSignInIDs as ids, mcpOAuthSignInStates } from "../../src/ui/mcp-o-auth-sign-in.states";
import interactions from "../../units/mcp-o-auth-sign-in/interactions.json";
import reactDark from "../../units/mcp-o-auth-sign-in/react.dark.layout.json";
import reactLight from "../../units/mcp-o-auth-sign-in/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "mcp-o-auth-sign-in";
const base = ids.state("base");
const choice = ids.state("choice");
const auto = ids.state("auto-start");
const selector = (id: string, part: string, method = "personal") => `id:${ids.part(id, method, part)}`;

type Node = {
  testID: string;
  text?: string;
  bounds: { x: number; y: number; width: number; height: number };
  background: string | null;
};

function expectButton(app: App, target: string, name: string) {
  expect(app.accessibility(target)).toMatchObject({ role: "button", name });
  expect(app.enabled(target)).toBe(true);
}

describe("McpOAuthSignIn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's states, control heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: Node[] = react.nodes;
      const referenceIDs = new Set(nodes.map((node) => node.testID));
      for (const { id, visible, integration, props } of mcpOAuthSignInStates) {
        expect(referenceIDs.has(ids.frame(id))).toBe(true);
        expect(referenceIDs.has(id)).toBe(visible);
        expect({ id, count: app.count(`id:${id}`) }).toEqual({ id, count: visible ? 1 : 0 });
        const methods = integration?.methods.filter((method) => method.type === "oauth") ?? [];
        for (const method of methods) {
          expect(referenceIDs.has(ids.method(id, method.id))).toBe(true);
          expect(referenceIDs.has(ids.part(id, method.id, "connect"))).toBe(
            (props.showStartButton ?? true) || methods.length > 1,
          );
        }
      }
      expect(referenceIDs.has(ids.part(auto, "personal", "field-workspace-input"))).toBe(true);
      expectHeightsAndFills(app, { nodes });
      const texts = app.texts();
      for (const { text } of nodes) if (text) expect(texts).toContain(text);
      expect(texts).toContain("Personal account");
      expect(texts).toContain("تسجيل الدخول مرة أخرى");
    });
  }

  test("pending and unavailable are both empty; only a final unavailable result notifies", async () => {
    const app = await openUnit(unit);
    const loading = ids.state("loading");
    const unavailable = ids.state("unavailable");
    expect(app.shows(`id:${loading}`)).toBe(false);
    expect(app.shows(`id:${unavailable}`)).toBe(false);
    expect(probeCount(app, `${loading}:unavailable`)).toBe(0);
    await app.waitUntil(() => probeCount(app, `${unavailable}:unavailable`) === 1);
    expect(probeCount(app, `${base}:unavailable`)).toBe(0);
  });

  test("filters out API keys and starts automatically only when there is one OAuth method", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).not.toContain("API key");
    expectButton(app, selector(base, "connect"), "Connect");
    expect(app.shows(selector(ids.state("hidden"), "connect"))).toBe(false);
    expect(app.shows(selector(auto, "connect"))).toBe(false);
    expect(app.accessibility(selector(auto, "field-workspace-input"))?.children[0]?.name).toBe("Workspace");
    expectButton(app, selector(auto, "continue"), "Continue");
    expectButton(app, selector(auto, "cancel"), "Cancel");
    expect(probeCount(app, `${auto}:active:true`)).toBe(1);
    expectButton(app, selector(choice, "connect"), "Connect");
    expectButton(app, selector(choice, "connect", "work"), "Connect");
    expect(probeCount(app, `${choice}:active:true`)).toBe(0);
    expectButton(app, selector(ids.state("rtl"), "connect", "work"), "تسجيل الدخول مرة أخرى");
  });

  test("a new directory resets the active form even with the same integration ID", async () => {
    const app = await openUnit(unit);
    const field = selector(base, "field-workspace-input");
    await app.press(selector(base, "connect"));
    await app.type(field, "Previous workspace");
    expect(app.value(field)).toBe("Previous workspace");
    await app.host.send("mcp-o-auth-sign-in:directory", "/projects/other");
    expect(app.shows(field)).toBe(false);
    expect(probeCount(app, `${base}:active:false`)).toBe(1);
    await app.press(selector(base, "connect"));
    expect(app.value(field)).toBe("");
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await expectHoverFill(app, reactLight, step.hover);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
      }
      expect(probeCount(app, `${from}:connected`)).toBe(0);
      expect(probeCount(app, `${from}:active:true`)).toBe(id === ids.state("hover") ? 0 : 1);
      expect(probeCount(app, `${from}:active:false`)).toBe(id === ids.state("cancel") ? 1 : 0);
      if (id === ids.state("required")) {
        expect(app.texts()).toContain("Fill in “Workspace” to continue");
      }
      if (id === ids.state("cancel")) {
        expect(app.shows(selector(base, "field-workspace-input"))).toBe(false);
        expectButton(app, selector(base, "connect"), "Connect");
      }
      if (id === ids.state("work-choice")) {
        const field = selector(choice, "field-workspace-input", "work");
        expect(app.accessibility(field)?.children[0]?.name).toBe("Organization");
        expect(app.value(field)).toBe("Docs team");
        expect(app.shows(selector(choice, "field-workspace-input"))).toBe(false);
      }
    });
  }
});
