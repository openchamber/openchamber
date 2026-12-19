import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { parallelComposerStripStates } from "../../src/ui/parallel-composer-strip.states";
import reactDark from "../../units/parallel-composer-strip/react.dark.layout.json";
import reactLight from "../../units/parallel-composer-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = parallelComposerStripStates.flatMap((state) => [
  state.id, `${state.id}-frame`, `${state.id}-variants`, `${state.id}-models`,
  ...state.composer.variants.flatMap((_variant, index) => [`${state.id}-variant-${index}`, `${state.id}-variant-${index}-tab`]),
  ...(state.composer.variants[state.composer.active]?.models ?? []).map((_model, index) => `${state.id}-model-${index}`),
]);

describe("ParallelComposerStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("parallel-composer-strip", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("parallel-composer-strip");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the summary names isolation and fusion, and the settings button opens the dialog", async () => {
    const app = await openUnit("parallel-composer-strip");
    const summary = [t("chat.parallel.isolation.shared"), t("chat.parallel.fuse.off")].join(" · ");
    expect(app.texts()).toContain(summary);
    expect(app.accessibility("id:parallel-shared-settings")?.label).toBe(t("chat.parallel.settings.openAria", { summary }));
    await app.press("id:parallel-shared-settings");
    await app.waitFor("id:parallel-shared-dialog");
    expect(app.texts()).toContain(t("chat.parallel.settings.title"));
    await app.press("id:parallel-shared-dialog-done");
    expect(probeCount(app, "parallel-shared-setup")).toBe(0);
  });

  test("variant tabs switch and remove once each; a single variant shows no tabs", async () => {
    const app = await openUnit("parallel-composer-strip");
    expect(app.count("id:parallel-shared-variants")).toBe(0);
    expect(app.accessibility("id:parallel-variants-variant-1-tab")?.selected).toBe(true);
    await app.press("id:parallel-variants-variant-0-tab");
    await app.press("id:parallel-variants-variant-1-remove");
    expect(probeCount(app, "parallel-variants-switch-variant")).toBe(1);
    expect(probeCount(app, "parallel-variants-remove-variant")).toBe(1);
  });

  test("a model chip counts its runs and its plus and minus run once each", async () => {
    const app = await openUnit("parallel-composer-strip");
    expect(app.texts()).toContain("×2");
    expect(app.accessibility("id:parallel-shared-model-1-increment")?.label).toBe(t("chat.parallel.models.increment", { model: "GPT-5" }));
    await app.press("id:parallel-shared-model-1-increment");
    await app.press("id:parallel-shared-model-0-decrement");
    expect(probeCount(app, "parallel-shared-increment")).toBe(1);
    expect(probeCount(app, "parallel-shared-decrement")).toBe(1);
  });

  test("exit runs once", async () => {
    const app = await openUnit("parallel-composer-strip");
    expect(app.accessibility("id:parallel-shared-exit")?.label).toBe(t("chat.parallel.exit"));
    await app.press("id:parallel-shared-exit");
    expect(probeCount(app, "parallel-shared-exit")).toBe(1);
  });

  test("a project that is not a repository turns isolation off once, and only when it is on", async () => {
    const app = await openUnit("parallel-composer-strip");
    await app.waitUntil(() => probeCount(app, "parallel-not-repo-isolated-isolate") === 1);
    expect(probeCount(app, "parallel-narrow-isolate")).toBe(0);
    expect(probeCount(app, "parallel-shared-isolate")).toBe(0);
  });

  test("worktrees without setup commands look them up for the project once; known commands are kept", async () => {
    const app = await openUnit("parallel-composer-strip");
    await app.waitUntil(() => probeCount(app, "parallel-setup-pending-setup") === 1);
    expect(probeCount(app, "parallel-setup-pending-resolve-setup:/work/parallel-setup-pending")).toBe(1);
    expect(probeCount(app, "parallel-rtl-setup")).toBe(0);
    expect(probeCount(app, "parallel-variants-resolve-setup:/work/parallel-variants")).toBe(0);
  });

  test("the settings dialog sets isolation and fusion, and adding a variant closes it first", async () => {
    const app = await openUnit("parallel-composer-strip");
    await app.press("id:parallel-shared-settings");
    await app.waitFor("id:parallel-shared-dialog");
    await app.press("id:parallel-shared-dialog-where-worktrees");
    expect(probeCount(app, "parallel-shared-isolate")).toBe(1);
    await app.press("id:parallel-shared-dialog-fusion-auto");
    expect(probeCount(app, "parallel-shared-fuse")).toBe(1);
    await app.press("id:parallel-shared-dialog-add-variant");
    expect(probeCount(app, "parallel-shared-add-variant")).toBe(1);
    await app.waitUntil(() => app.count("id:parallel-shared-dialog") === 0);
  });

  test("outside a repository the worktrees option cannot be chosen", async () => {
    const app = await openUnit("parallel-composer-strip");
    await app.press("id:parallel-narrow-settings");
    await app.waitFor("id:parallel-narrow-dialog");
    expect(app.enabled("id:parallel-narrow-dialog-where-worktrees")).toBe(false);
  });

  test("the add-variant button adds once", async () => {
    const app = await openUnit("parallel-composer-strip");
    expect(app.accessibility("id:parallel-variants-add-variant")?.label).toBe(t("chat.parallel.settings.addVariant"));
    await app.press("id:parallel-variants-add-variant");
    expect(probeCount(app, "parallel-variants-add-variant")).toBe(1);
  });
});
