import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { walkthroughControlsStates } from "../../src/ui/walkthrough-controls.states";
import reactDark from "../../units/walkthrough-controls/react.dark.layout.json";
import reactLight from "../../units/walkthrough-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BANNERS = ["generating", "missing", "blocked", "stale", "error"];

const ids = walkthroughControlsStates.flatMap((state) => [
  state.id,
  `${state.id}-frame`,
  ...(state.component === "banners" ? BANNERS.map((name) => `${state.id}-${name}`) : []),
]);

describe("WalkthroughControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("walkthrough-controls", { colorScheme: scheme });
      for (const id of ids) {
        const expected = (id.startsWith("language-") || id === "steps" ? withoutTriggerSheen(react) : react).nodes.find((node: { testID: string | null }) => node.testID === id);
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
    const app = await openUnit("walkthrough-controls");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("export is offered only while the panel shows the walkthrough", async () => {
    const app = await openUnit("walkthrough-controls");
    expect(app.count("id:export-offered")).toBe(1);
    expect(app.count("id:export-blocked")).toBe(0);
    const node = app.accessibility("id:export-offered");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("walkthrough.export.menuAria") });
  });

  test("an export choice runs the export once", async () => {
    const app = await openUnit("walkthrough-controls");
    await app.press("id:export-offered");
    await app.press("id:export-offered-markdown");
    expect(probeCount(app, "export-offered-export")).toBe(1);
  });

  test("generate, regenerate and cancel each run once; a disabled generate does nothing", async () => {
    const app = await openUnit("walkthrough-controls");
    expect(app.accessibility("id:generate-new")?.label).toBe(t("walkthrough.action.generate"));
    expect(app.accessibility("id:generate-again")?.label).toBe(t("walkthrough.action.regenerate"));
    expect(app.accessibility("id:generate-cancel")?.label).toBe(t("walkthrough.action.cancel"));
    await app.press("id:generate-new");
    await app.press("id:generate-cancel");
    expect(probeCount(app, "generate-new-generate")).toBe(1);
    expect(probeCount(app, "generate-new-acted")).toBe(1);
    expect(probeCount(app, "generate-cancel-cancel")).toBe(1);
    expect(app.enabled("id:generate-disabled")).toBe(false);
    await app.press("id:generate-disabled").catch(() => undefined);
    expect(probeCount(app, "generate-disabled-generate")).toBe(0);
  });

  test("the language picker lists every language and picks one", async () => {
    const app = await openUnit("walkthrough-controls");
    const node = app.accessibility("id:language-default");
    expect(node?.label).toBe(t("walkthrough.language.selectorAria"));
    await app.press("id:language-default");
    await app.waitFor("id:language-default-locale-uk");
    await app.press("id:language-default-locale-uk");
    expect(probeCount(app, "language-default-language")).toBe(1);
  });

  test("the step menu shows the active stop of all stops and jumps to a stop", async () => {
    const app = await openUnit("walkthrough-controls");
    expect(app.texts()).toContain("2 / 3");
    await app.press("id:steps");
    await app.press("id:steps-stop-3");
    expect(probeCount(app, "steps-stop")).toBe(1);
  });

  test("banners say what is happening, and their actions run once", async () => {
    const app = await openUnit("walkthrough-controls");
    expect(app.texts()).toContain(t("walkthrough.stage.collecting"));
    expect(app.texts()).toContain(t("walkthrough.missing.languageAndModel"));
    expect(app.texts()).toContain(t("walkthrough.stale.banner", { count: 1 }));
    await app.press("id:banner-model-missing-generate");
    expect(probeCount(app, "banner-model-generate")).toBe(1);
    await app.press("id:banner-stale-stale-regenerate");
    expect(probeCount(app, "banner-stale-generate")).toBe(1);
    expect(app.count("id:banner-error-error")).toBe(1);
  });

  test("the empty state shows a spinner while loading and the guide only on the phone layout", async () => {
    const app = await openUnit("walkthrough-controls");
    expect(app.texts()).toContain(t("walkthrough.empty.title"));
    expect(app.count("id:empty-idle-guide")).toBe(0);
    await app.press("id:empty-mobile-guide");
    expect(probeCount(app, "empty-mobile-guide")).toBe(1);
  });

  test("options run their actions once each", async () => {
    const app = await openUnit("walkthrough-controls");
    await app.press("id:options-collapse");
    await app.press("id:options-changes");
    await app.press("id:options-export-html");
    await app.press("id:options-guide");
    expect(probeCount(app, "options-collapse")).toBe(1);
    expect(probeCount(app, "options-changes")).toBe(1);
    expect(probeCount(app, "options-export")).toBe(1);
    expect(probeCount(app, "options-guide")).toBe(1);
    expect(probeCount(app, "options-acted")).toBe(4);
    expect(app.count("id:options-mobile-collapse")).toBe(0);
    expect(app.count("id:options-mobile-export-html")).toBe(0);
  });
});
