import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { providersPageStates } from "../../src/ui/providers-page.states";
import reactDark from "../../units/providers-page/react.dark.layout.json";
import reactLight from "../../units/providers-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const unit = "providers-page";
const open = (branch: string) => openUnit(unit, {}, { state: `${unit}-${branch}` });

describe("ProvidersPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the provider grid matches React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [`${unit}-grid`, `${unit}-grid-grid-provider-anthropic`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        const selector = `id:${id}`;
        await app.waitFor(selector);
        expectReactBox({ id: expected?.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: expected?.testID, height: expected.bounds.height, fill: expected.background,
        });
      }
      // The title is there for screen readers alone.
      expectReactTexts(app, react.nodes, ["Providers"]);
    });
  }

  test("each named fixture mounts a page", async () => {
    for (const state of providersPageStates) {
      const app = await openUnit(unit, {}, { state: state.id });
      expect(app.count(`id:${state.id}`)).toBe(1);
      expect(app.texts().length).toBeGreaterThan(0);
    }
  });

  test("connecting opens the provider picker; Back restores the grid", async () => {
    const app = await open("grid");
    const connect = `id:${unit}-grid-grid-connect`;
    const back = `id:${unit}-grid-back`;
    expect(app.accessibility(connect)).toMatchObject({ role: "button", disabled: false });
    await app.press(connect);
    await app.waitFor(`id:${unit}-grid-picker`);
    expect(app.accessibility(back)).toMatchObject({ role: "button", name: "All providers", disabled: false });
    await app.press(back);
    expect(app.count(connect)).toBe(1);
  });

  test("enterprise mode removes the Connect action", async () => {
    const app = await open("locked");
    await app.waitFor(`id:${unit}-locked-grid-enterprise`);
    expect(app.count(`id:${unit}-locked-grid-connect`)).toBe(0);
  });

  test("catalog failure and a pending catalog have different picker text", async () => {
    const loading = await open("picker-loading");
    const failed = await open("picker-failed");
    expect(loading.texts()).toContain("Loading...");
    expect(failed.texts()).toContain("Unable to load provider list");
  });

  test("model visibility submits the complete model list and Show all clears it", async () => {
    const app = await open("detail");
    const id = `${unit}-detail`;
    const hide = `id:${id}-hide-all`;
    const model = `id:${id}-visibility-sonnet`;
    expect(app.accessibility(model)).toMatchObject({ name: "Hide model", role: "button", disabled: false });
    await app.press(hide);
    await app.waitUntil(() => probeCount(app, `${id}:visibility:anthropic:replace:sonnet,haiku`) === 1);
    expect(app.accessibility(model)?.name).toBe("Show model");
    await app.press(`id:${id}-show-all`);
    await app.waitUntil(() => probeCount(app, `${id}:visibility:anthropic:replace:`) === 1);
    expect(app.accessibility(model)?.name).toBe("Hide model");
  });

  test("loading credentials keeps models visible, and a confirmed missing login hides them", async () => {
    const loading = await open("loading-auth");
    await loading.waitFor(`id:${unit}-loading-auth-model-sonnet`);
    const missing = await open("missing-auth");
    expect(missing.count(`id:${unit}-missing-auth-model-sonnet`)).toBe(0);
    expect(missing.texts()).toContain("Accounts");
    const empty = await open("empty-models");
    expect(empty.texts()).toContain("OpenCode lists no models for this provider.");
  });
});
