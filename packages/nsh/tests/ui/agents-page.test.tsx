import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { agentsPageStates } from "../../src/ui/agents-page.states";
import reactDark from "../../units/agents-page/react.dark.layout.json";
import reactLight from "../../units/agents-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...agentsPageStates];
const part = (state: string, name: string) => `id:agents-page-${state}-${name}`;

describe("AgentsPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("agents-page", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("agents-page");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an agent cannot be edited until its config is read", async () => {
    const app = await openUnit("agents-page");
    expect(app.accessibility(part("loading", "form"))?.disabled).toBe(true);
    expect(app.accessibility(part("loading", "form"))?.busy).toBe(true);
    expect(app.accessibility(part("loaded", "form"))?.disabled).toBe(false);
    expect(app.value(part("loaded", "system"))).toBe("You review diffs. Point at the line, say what breaks, propose the smallest fix.");
  });

  test("a config that could not be read says so and offers a retry", async () => {
    const app = await openUnit("agents-page");
    expect(app.accessibility(part("load-failed", "load-failed-text"))?.name).toBe("Could not load the agent config.");
    expect(app.accessibility(part("load-failed", "retry"))?.name).toBe("Retry");
    await app.press(part("load-failed", "retry"));
    expect(app.shows(part("load-failed", "retry"))).toBe(true);
    expect(app.accessibility(part("load-failed", "form"))?.disabled).toBe(true);
    expect(app.count(part("loaded", "load-failed"))).toBe(0);
  });

  test("a runtime-provided agent says where it comes from", async () => {
    const app = await openUnit("agents-page");
    expect(app.shows(part("runtime", "runtime-note"))).toBe(true);
    expect(app.count(part("loaded", "runtime-note"))).toBe(0);
  });

  test("temperature, Top P and Steps save on change, each once, with the stored values kept", async () => {
    const app = await openUnit("agents-page");
    const write = (values: { temperature: number | null; top_p: number | null; steps: number | null }) =>
      `agents-page-loaded:updateAgent:${JSON.stringify({ ...values, mode: "primary" })}`;
    expect(app.shows(part("loaded", "temperature-clear"))).toBe(true);
    await app.press(part("loaded", "temperature-clear"));
    await app.waitUntil(() => probeCount(app, write({ temperature: null, top_p: 0.9, steps: 20 })) === 1);
    expect(app.count(part("loaded", "temperature-clear"))).toBe(0);
    await app.press(part("loaded", "steps-clear"));
    await app.waitUntil(() => probeCount(app, write({ temperature: null, top_p: 0.9, steps: null })) === 1);
    await app.press(part("loaded", "top-p-clear"));
    await app.waitUntil(() => probeCount(app, write({ temperature: null, top_p: null, steps: null })) === 1);
    expect(probeCount(app, "agents-page-loading:updateAgent:description,mode,model,name,request,steps,system")).toBe(0);
  });

  test("the stored config fills the form: description, system prompt and the clear buttons of set numbers", async () => {
    const app = await openUnit("agents-page");
    expect(app.value(part("loaded", "description"))).toBe("Reviews every change before it lands");
    expect(app.value(part("loaded", "system"))).toBe("You review diffs. Point at the line, say what breaks, propose the smallest fix.");
    for (const name of ["temperature-clear", "top-p-clear", "steps-clear"]) expect(app.accessibility(part("loaded", name))?.role).toBe("button");
    expect(app.accessibility(part("loaded", "temperature-clear"))?.name).toBe("Clear temperature override");
  });

  test("a runtime-provided agent offers its runtime description and system prompt as placeholders", async () => {
    const app = await openUnit("agents-page");
    expect(app.value(part("runtime", "description"))).toBe("");
    expect(app.shows(part("runtime", "legacy-note"))).toBe(true);
  });

  test("creating the new agent ends the draft for the whole page and selects it", async () => {
    const app = await openUnit("agents-page");
    await app.press(part("new", "create"));
    await app.waitUntil(() => probeCount(app, "agents-page-new:setSelectedAgent:reviewer") === 1);
    await app.waitFor(part("new", "load-failed"));
    expect(app.count(part("new", "create"))).toBe(0);
  });

  test("a new agent shows its name field and creates once named, or cancels the draft", async () => {
    const app = await openUnit("agents-page");
    expect(app.shows(part("new", "name"))).toBe(true);
    expect(app.count(part("new", "permissions"))).toBe(0);
    expect(app.count(part("loaded", "create"))).toBe(0);
    expect(app.accessibility(part("new", "create"))?.disabled).toBe(false);
    await app.press(part("new", "create"));
    await app.waitUntil(() => probeCount(app, "agents-page-new:createAgent:reviewer") === 1);
    expect(probeCount(app, "agents-page-new:setAgentDraft:none")).toBe(1);
  });

  test("cancelling a new agent drops the draft and the selection", async () => {
    const app = await openUnit("agents-page");
    await app.press(part("new", "cancel"));
    expect(probeCount(app, "agents-page-new:setAgentDraft:none")).toBe(1);
    expect(probeCount(app, "agents-page-new:setSelectedAgent:none")).toBe(1);
    expect(app.shows(part("new", "empty"))).toBe(true);
    expect(app.shows(part("loaded", "empty"))).toBe(true);
  });

  test("an existing agent shows its permissions below the form", async () => {
    const app = await openUnit("agents-page");
    expect(app.shows(part("loaded", "permissions"))).toBe(true);
    expect(app.count(part("loaded", "name"))).toBe(0);
  });
});
