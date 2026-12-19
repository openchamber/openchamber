import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { pullRequestWatchStripStates } from "../../src/ui/pull-request-watch-strip.states";
import interactions from "../../units/pull-request-watch-strip/interactions.json";
import reactDark from "../../units/pull-request-watch-strip/react.dark.layout.json";
import reactLight from "../../units/pull-request-watch-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "pull-request-watch-strip";
const id = (part: string) => `id:${unit}-${part}`;
const prefix = (part: string) => `${unit}-${part}`;
const watchUrl = (part: string, index = 0) =>
  pullRequestWatchStripStates.find((state) => state.id === prefix(part))!.watches[index].url;

async function openStrip(colorScheme: "light" | "dark" = "light", params = {}) {
  const app = await openUnit(unit, { platform: "linux", colorScheme }, params);
  await app.waitFor("id:fixture");
  return app;
}

describe("PullRequestWatchStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openStrip(scheme);
      for (const state of pullRequestWatchStripStates) {
        expect(app.count(`id:${state.id}`)).toBe(state.props.sessionId && state.watches.length > 0 ? 1 : 0);
      }
      for (const node of react.nodes) {
        const selector = `id:${node.testID}`;
        if (!node.testID || node.testID.endsWith("-label")) continue;
        expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openStrip();
    for (const node of reactLight.nodes) {
      if (node.text) expect(app.texts()).toContain(node.text);
    }
    expect(app.texts()).toContain("En attente de la merge request !17");
    expect(app.texts()).toContain("En attente de la pull request #42");
  });

  test("the single watch label stays inside the narrow row and the RTL row mirrors its stop", async () => {
    const app = await openStrip();
    const narrow = app.layout(id("narrow-row-0"))!;
    const label = app.layout(id("narrow-row-0-label"))!;
    const stop = app.layout(id("narrow-row-0-stop"))!;
    expect(label.x + label.width).toBeLessThan(stop.x);
    expect(stop.x + stop.width).toBeLessThan(narrow.x + narrow.width);
    expect(app.layout(id("rtl-row-0-stop"))!.x).toBeLessThan(app.layout(id("rtl-row-0-label"))!.x);
  });

  test("every rendered control has a translated name, with disclosure state on the toggle", async () => {
    const app = await openStrip();
    for (const state of pullRequestWatchStripStates) {
      if (!state.props.sessionId || state.watches.length === 0) continue;
      const expanded = !!state.props.defaultExpanded;
      if (state.watches.length > 1) {
        const selector = `id:${state.id}-toggle`;
        const name = reactLight.nodes.find((node: { testID: string }) => node.testID === `${state.id}-toggle`)?.text;
        expect(name).toBeTruthy();
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name, expanded });
        expect(app.accessibility(`id:${state.id}-stop-all`)).toMatchObject({ role: "button", name: "Tout arrêter" });
      }
      if (expanded || state.watches.length === 1) {
        for (const index of state.watches.keys()) {
          expect(app.accessibility(`id:${state.id}-row-${index}-stop`)).toMatchObject({ role: "button", name: "Ne plus suivre" });
        }
      }
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openStrip();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const from = `id:${interaction.from}`;
      if (interaction.id.includes("-expand-by-")) expect(app.accessibility(`${from}-toggle`)?.expanded).toBe(true);
      if (interaction.id.includes("-collapse-by-")) {
        expect(app.accessibility(`${from}-toggle`)?.expanded).toBe(false);
        expect(app.count(`${from}-row-0`)).toBe(0);
      }
      if (interaction.id === prefix("stop-one")) {
        expect(app.count(`${from}-row-2`)).toBe(0);
        expect(app.count(`${from}-row-1`)).toBe(1);
        expect(app.accessibility(`${from}-toggle`)?.expanded).toBe(true);
        await app.waitUntil(() => probeCount(app, `${interaction.from}:${watchUrl("expanded", 1)}`) === 1);
        expect(probeCount(app, `${interaction.from}:all`)).toBe(0);
      }
      if (interaction.id === prefix("stop-last") || interaction.id === prefix("stop-all")) {
        const target = interaction.id === prefix("stop-all") ? "all" : watchUrl("single");
        expect(app.count(from)).toBe(0);
        await app.waitUntil(() => probeCount(app, `${interaction.from}:${target}`) === 1);
        expect(app.count(id("expanded"))).toBe(1);
      }
      if (interaction.id === prefix("stop-failure")) {
        expect(app.texts()).toContain("Impossible de joindre le serveur pour arrêter le suivi. Réessayez.");
        expect(app.count(id("failed-row-0"))).toBe(1);
        await app.waitUntil(() => probeCount(app, `${prefix("failed")}:${watchUrl("failed")}`) === 1);
      }
    });
  }

  test("without a host stop action, disabled stops do nothing", async () => {
    const app = await openStrip("light", { disabled: "true" });
    for (const part of ["single-row-0-stop", "collapsed-stop-all"]) {
      expect(app.accessibility(id(part))?.disabled).toBe(true);
      await expect(app.press(id(part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, `${prefix("single")}:${watchUrl("single")}`)).toBe(0);
    expect(probeCount(app, `${prefix("collapsed")}:all`)).toBe(0);
    expect(app.count(id("single"))).toBe(1);
    expect(app.count(id("collapsed"))).toBe(1);
  });

  test("hovering the row label shows the full title supplied by the watch", async () => {
    const app = await openStrip();
    await app.hover(id("single-row-0-label"));
    await app.waitFor(id("single-row-0-title-tooltip"));
    expect(app.texts()).toContain(pullRequestWatchStripStates.find((state) => state.id === prefix("single"))?.watches[0].title);
  });
});
