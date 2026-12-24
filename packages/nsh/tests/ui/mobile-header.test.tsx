import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mobileHeaderStates } from "../../src/ui/mobile-header.states";
import reactDark from "../../units/mobile-header/react.dark.layout.json";
import reactLight from "../../units/mobile-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const parts = ["", "-bar", "-sessions", "-title", "-label", "-workspace", "-metadata-trigger", "-spacer", "-changes-dot"];
const named = "mobile-header-named";
const label = (id: string) => `id:${id}-label`;

describe("MobileHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-header", { colorScheme: scheme });
      for (const { id: state } of mobileHeaderStates) {
        for (const suffix of parts) {
          const id = `${state}${suffix}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          if (!expected) {
            expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
            continue;
          }
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-header");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the title is the trimmed live title, untitled when it is blank, the cached global title when there is no live record", async () => {
    const app = await openUnit("mobile-header");
    expect(app.accessibility(label(named))?.name).toBe("Fix the sidebar sync");
    expect(app.accessibility(label("mobile-header-blank"))?.name).toBe(t("mobile.sessions.untitled"));
    expect(app.accessibility(label("mobile-header-missing"))?.name).toBe("Cached header title");
    expect(app.accessibility(label("mobile-header-rtl"))?.name).toBe("إصلاح مزامنة الشريط الجانبي");
  });

  test("with no selected session and a draft open the title is the draft label", async () => {
    const app = await openUnit("mobile-header", {}, { variant: "draft" });
    for (const { id } of mobileHeaderStates) expect(app.accessibility(label(id))?.name).toBe(t("sessions.switcher.draftTitle"));
  });

  test("an open run without a title leaves the live title and hides the metadata button", async () => {
    const app = await openUnit("mobile-header", {}, { variant: "run" });
    expect(app.accessibility(label(named))?.name).toBe("Fix the sidebar sync");
    expect(app.accessibility(label("mobile-header-missing"))?.name).toBe(t("mobile.sessions.untitled"));
    expect(app.count(`id:${named}-metadata-trigger`)).toBe(0);
  });

  test("the metadata button is shown outside a run", async () => {
    const app = await openUnit("mobile-header");
    expect(app.count(`id:${named}-metadata-trigger`)).toBe(1);
  });

  test("the compact title is followed by a spacer and does not take the free width", async () => {
    const app = await openUnit("mobile-header");
    // The spacer has no height, and the test host lists no view without one: the free width shows it.
    const free = (id: string) => {
      const title = app.layout(`id:${id}-title`);
      const next = app.layout(`id:${id}-metadata-trigger`);
      if (!title || !next) throw new Error(`${id} has no title or metadata button`);
      return { title: title.width, after: next.x - title.x - title.width };
    };
    const compact = free("mobile-header-compact");
    expect(compact.after).toBeGreaterThan(compact.title);
    expect(free(named).after).toBeLessThan(8);
  });

  test("controls are named buttons", async () => {
    const app = await openUnit("mobile-header");
    expect(app.accessibility(`id:${named}-sessions`)).toMatchObject({ role: "button", label: t("mobile.sessions.openSheetAria") });
    expect(app.accessibility(`id:${named}-title`)).toMatchObject({ role: "button", label: t("sessions.switcher.openAria"), expanded: false });
    expect(app.accessibility(`id:${named}-workspace`)).toMatchObject({ role: "button", label: t("mobile.header.openWorkspaceAria") });
  });

  test("uncommitted changes add the dot and name the workspace button for them", async () => {
    const clean = await openUnit("mobile-header");
    expect(clean.count(`id:${named}-changes-dot`)).toBe(0);
    const app = await openUnit("mobile-header", {}, { variant: "changes" });
    expect(app.count(`id:${named}-changes-dot`)).toBe(1);
    expect(app.accessibility(`id:${named}-workspace`)).toMatchObject({ role: "button", label: t("mobile.header.openWorkspaceWithChangesAria") });
  });

  test("the sessions and workspace buttons call their handler once each", async () => {
    const app = await openUnit("mobile-header");
    await app.press(`id:${named}-sessions`);
    await app.press(`id:${named}-workspace`);
    expect(probeCount(app, "sessions")).toBe(1);
    expect(probeCount(app, "workspace")).toBe(1);
  });

  test("the title toggles the session switcher", async () => {
    const app = await openUnit("mobile-header");
    await app.press(`id:${named}-title`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(true);
    await app.waitFor(`id:${named}-switcher-panel`);
    await app.press(`id:${named}-title`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(false);
  });

  test("Escape closes the switcher", async () => {
    const app = await openUnit("mobile-header");
    await app.press(`id:${named}-title`);
    await app.keyboard.press("escape");
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(false);
  });

  test("opening the sessions or the workspace closes the switcher before the handler runs", async () => {
    const app = await openUnit("mobile-header");
    await app.press(`id:${named}-title`);
    await app.press(`id:${named}-sessions`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(false);
    expect(probeCount(app, "sessions")).toBe(1);
    await app.press(`id:${named}-title`);
    await app.press(`id:${named}-workspace`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(false);
    expect(probeCount(app, "workspace")).toBe(1);
  });

  test("opening the metadata closes the switcher, and opening the switcher closes the metadata", async () => {
    const app = await openUnit("mobile-header");
    await app.press(`id:${named}-title`);
    await app.press(`id:${named}-metadata-trigger`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(false);
    await app.waitFor(`id:${named}-metadata-panel`);
    await app.press(`id:${named}-title`);
    expect(app.accessibility(`id:${named}-title`)?.expanded).toBe(true);
    await app.waitUntil(() => app.count(`id:${named}-metadata-panel`) === 0);
  });

  test("the round buttons take React's hover fill", async () => {
    const app = await openUnit("mobile-header");
    // The React reading names its round buttons header-back and header-more.
    const button = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "header-back");
    await app.hover(`id:${named}-sessions`);
    expectReactBox({ id: `${named}-sessions`, hover: app.viewStyle(`id:${named}-sessions`)?.backgroundColor ?? null }, {
      id: `${named}-sessions`, hover: button?.states?.hover?.background,
    });
  });
});
