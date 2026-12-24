import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/use-composer-rows/react.dark.layout.json";
import reactLight from "../../units/use-composer-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = (state: string) => `use-composer-rows-${state}`;
const target = (state: string, name?: string) => `id:${prefix(state)}${name ? `-${name}` : ""}`;

describe("useComposerRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the visible status and mobile rows in ${scheme}`, async () => {
      const app = await openUnit("use-composer-rows", { colorScheme: scheme });
      for (const [id, reference] of [
        ["use-composer-rows-setup-setup", "use-composer-rows-setup"],
        ["use-composer-rows-space-space-wait", "use-composer-rows-space"],
        ["use-composer-rows-mobile-mobile", "use-composer-rows-mobile-mobile"],
      ] as const) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === reference);
        if (!expected) throw new Error(`Missing React layout for ${reference}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows the missing-folder reason before trust and keeps the mobile controls out of the desktop", async () => {
    const app = await openUnit("use-composer-rows");
    expect(app.count(`${target("missing-with-paused")} >> role:button[Review and trust]`)).toBe(0);
    expect(app.count(`${target("paused")} >> role:button[Review and trust]`)).toBe(1);
    expect(app.count(target("existing", "mobile"))).toBe(0);
    expect(app.count(target("mobile", "mobile"))).toBe(1);
    expect(app.count(target("mobile-btw", "mobile"))).toBe(1);
    expect(app.count(target("mobile-btw", "model"))).toBe(0);
  });

  test("shows Creating session only after the delay and cancels it when creation ends", async () => {
    const app = await openUnit("use-composer-rows", { clock: {} });
    const clock = app.clock;
    if (!clock) throw new Error("The composer delay test needs a manual clock");
    const creating = target("creating", "creating");
    expect(app.count(creating)).toBe(0);
    await clock.runFor(299);
    expect(app.count(creating)).toBe(0);
    await clock.runFor(1);
    expect(app.count(`${creating} >> text:Creating session…`)).toBe(1);
    expect(app.count(target("created", "creating"))).toBe(0);
    expect(app.count(target("setup", "creating"))).toBe(0);
    expect(app.count(target("setup", "setup"))).toBe(1);
    await app.press(target("creating", "complete"));
    expect(app.count(creating)).toBe(0);
    await clock.runFor(300);
    expect(app.count(creating)).toBe(0);
  });

  test("shows agent status only when the selected agent can take the next message", async () => {
    const app = await openUnit("use-composer-rows");
    for (const state of ["agent-next", "agent-picked", "agent-waiting", "agent-local"]) {
      expect(app.count(`${target(state, "agent")} >> text:Next message goes to Plan`)).toBe(1);
    }
    expect(app.count(`${target("agent-automatic", "agent")} >> text:Selected agent: Plan`)).toBe(1);
    for (const state of ["agent-same", "agent-reconciling", "agent-queued", "agent-shell"]) {
      expect(app.count(target(state, "agent"))).toBe(0);
    }
  });

  test("applying a suggestion sets the exact draft, then focuses desktop or expands mobile", async () => {
    const app = await openUnit("use-composer-rows");
    for (const state of ["suggestion-content", "suggestion-queue", "suggestion-form", "suggestion-btw-panel"]) {
      expect(app.count(`${target(state)} >> role:button[Use suggested message]`)).toBe(0);
    }
    for (const [state, outcome] of [["suggestion", "focus"], ["suggestion-mobile", "expand"]]) {
      const button = `${target(state)} >> role:button[Use suggested message]`;
      expect(app.accessibility(button)?.disabled).toBe(false);
      await app.press(button);
      await app.waitUntil(() => probeCount(app, `${prefix(state)}:${outcome}`) === 1);
      expect(probeCount(app, `${prefix(state)}:suggest:Continue the review`)).toBe(1);
    }
  });

  test("the mobile model control opens the model panel", async () => {
    const app = await openUnit("use-composer-rows");
    const model = target("mobile", "model");
    expect(app.accessibility(model)?.role).toBe("button");
    await app.press(model);
    await app.waitUntil(() => probeCount(app, `${prefix("mobile")}:panel:model`) === 1);
  });
});
