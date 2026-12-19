import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { signInsHereTooStates } from "../../src/ui/sign-ins-here-too.states";
import reactDark from "../../units/sign-ins-here-too/react.dark.layout.json";
import reactLight from "../../units/sign-ins-here-too/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = (mode: string) => `sign-ins-here-too-${mode}`;
const target = (mode: string, part?: string) => `id:${prefix(mode)}${part ? `-${part}` : ""}`;

describe("SignInsHereToo", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`empty stays absent and every populated state matches React, ${scheme}`, async () => {
      const app = await openUnit("sign-ins-here-too", { colorScheme: scheme });
      for (const { id, logins } of signInsHereTooStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (logins.length === 0) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sign-ins-here-too");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("keeps the standard host out of the title, and names or counts the other machines", async () => {
    const app = await openUnit("sign-ins-here-too");
    expect(app.count(`${target("ready", "row-0")} >> text:GitHub · alex`)).toBe(1);
    expect(app.count(`${target("ready", "row-0")} >> text:On Studio`)).toBe(1);
    expect(app.count(`${target("ready", "row-1")} >> text:Other machines with it: 2`)).toBe(1);
    expect(app.texts()).toContain("GitLab · Обліковий запис для перевірки змін · code.example.test");
  });

  test("opens and cancels the tracker authorization, refreshing sign-ins exactly once", async () => {
    const app = await openUnit("sign-ins-here-too");
    const trigger = target("ready", "row-3-action");
    expect(app.accessibility(trigger)).toMatchObject({ role: "button", name: "Sign in", disabled: false });
    await app.press(trigger);
    await app.waitFor(target("ready", "dialog"));
    expect(app.count("role:dialog[Sign in to Linear]")).toBe(1);
    expect(app.accessibility(target("ready", "cancel"))).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(probeCount(app, `${prefix("ready")}:start-tracker`)).toBe(1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, `${prefix("ready")}:refresh`) === 1);
    expect(app.count(target("ready", "dialog"))).toBe(0);
    expect(probeCount(app, `${prefix("ready")}:stop-tracker`)).toBe(1);
  });

  test("keeps an unresolved source control provider loading and directs unavailable sign-ins to Settings", async () => {
    const app = await openUnit("sign-ins-here-too");
    await app.press(target("source-loading", "row-2-action"));
    await app.waitFor(target("source-loading", "loading"));
    expect(app.count(target("source-loading", "settings"))).toBe(0);
    await app.keyboard.press("escape");
    await app.press(target("no-runtime", "row-0-action"));
    await app.waitFor(target("no-runtime", "unavailable"));
    const settings = target("no-runtime", "settings");
    expect(app.accessibility(settings)).toMatchObject({ role: "button", name: "Open Settings", disabled: false });
    await app.press(settings);
    const call = `${prefix("no-runtime")}:settings:{"type":"source-control","provider":"github","instance":"github.com"}`;
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.count(target("no-runtime", "dialog"))).toBe(0);
  });

  test("disables only the OpenCode row being prepared and does not trigger it again", async () => {
    const app = await openUnit("sign-ins-here-too");
    const action = target("oauth-preparing", "row-5-action");
    await app.press(action);
    expect(app.accessibility(action)?.disabled).toBe(true);
    expect(app.accessibility(target("oauth-preparing", "row-3-action"))?.disabled).toBe(false);
    await expect(app.press(action)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    const call = `${prefix("oauth-preparing")}:prepare:openai:browser`;
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.count(target("oauth-preparing", "dialog"))).toBe(0);
  });
});
