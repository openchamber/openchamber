import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { currentSpaces, staleReadFailure } from "../../src/ui/spaces-view.states";
import reactDark from "../../units/spaces-view/react.dark.layout.json";
import reactLight from "../../units/spaces-view/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const id = (state: string) => `spaces-view-${state}`;
const open = (state: string) => openUnit("spaces-view", {}, { state: id(state) });

describe("SpacesView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty page matches React's height, fill and text, ${scheme}`, async () => {
      const app = await openUnit("spaces-view", { colorScheme: scheme });
      const node = react.nodes.find((node: { testID: string | null }) => node.testID === id("base"));
      expect(node).toBeDefined();
      if (!node) return;
      expectReactBox({ id: id("base"), height: app.layout(`id:${id("base")}`)?.height }, { id: id("base"), height: node.bounds.height });
      expectReactBox({ id: id("base"), fill: app.viewStyle(`id:${id("base")}`)?.backgroundColor ?? null }, {
        id: id("base"), fill: node.background,
      });
      expectReactTexts(app, react.nodes);
    });
  }

  test("without a selected project there is no page", async () => {
    const app = await open("missing-project");
    expect(app.count(`id:${id("missing-project")}`)).toBe(0);
  });

  test("loading, empty and failed reads say different things", async () => {
    const loading = await open("loading");
    expect(loading.texts()).toContain(t("spaces.page.loading"));
    const empty = await open("base");
    expect(empty.texts()).toContain(t("spaces.page.empty"));
    const failed = await open("failed");
    expect(failed.texts()).toContain(t("spaces.page.loadFailed", { reason: t("spaces.failure.unexpected", { message: staleReadFailure }) }));
    expect(failed.texts()).not.toContain(t("spaces.page.empty"));
    const known = await open("known-error");
    expect(known.texts()).toContain(t("spaces.page.loadFailed", { reason: t("spaces.failure.dockerMissing") }));
  });

  test("shows only the selected project's spaces, even after a refresh fails", async () => {
    for (const state of ["list", "stale"]) {
      const app = await open(state);
      for (const entry of currentSpaces.slice(0, 2)) expect(app.texts()).toContain(entry.name);
      for (const entry of currentSpaces.slice(2)) expect(app.texts()).not.toContain(entry.name);
    }
    const stale = await open("stale");
    expect(stale.texts()).toContain(t("spaces.page.loadFailed", { reason: t("spaces.failure.unexpected", { message: staleReadFailure }) }));
  });

  test("New opens creation and Escape closes it", async () => {
    const app = await open("base");
    const btn = `id:${id("base")}-new`;
    expect(app.accessibility(btn)?.role).toBe("button");
    expect(app.accessibility(btn)?.name).toBe(t("spaces.page.new"));
    await app.press(btn);
    expect(app.count("role:dialog")).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count("role:dialog")).toBe(0);
  });
});
