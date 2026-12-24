import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  contextPagesHeaderChild,
  contextPagesHeaderLongTitle,
  contextPagesHeaderStates,
} from "../../src/ui/context-pages-header.states";
import interactions from "../../units/context-pages-header/interactions.json";
import reactDark from "../../units/context-pages-header/react.dark.layout.json";
import reactLight from "../../units/context-pages-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const listLabel = "Спільні сторінки";
const backLabel = `Назад до ${listLabel}`;
const pageBack = "context-pages-header-page-back";
const backProbe = "context-pages-header-back";
type HeaderReference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };
const reference = {
  light: reactLight,
  dark: reactDark,
} satisfies Record<"light" | "dark", HeaderReference>;

async function openHeader(colorScheme: "light" | "dark" = "light", platform: "ios" | "macos" = "macos", state?: string) {
  const app = await openUnit(state ?? "context-pages-header", { colorScheme, platform, clock: {} });
  await app.waitFor(`id:${state ? `${state}-back` : pageBack}`);
  return app;
}

describe("ContextPagesHeader", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's heights, fills and text (${scheme})`, async () => {
      const app = await openHeader(scheme);
      for (const { id, width } of contextPagesHeaderStates) {
        const frame = reference[scheme].nodes.find((node: HeaderReference["nodes"][number]) => node.testID === `${id}-frame`);
        expect(frame).toBeDefined();
        expect(app.layout(`id:${id}-frame`)?.width).toBe(frame?.bounds.width);
        expect(frame?.bounds.width).toBe(width);
      }
      expectReferenceBoxes(app, reference[scheme]);
      const texts = app.texts();
      for (const node of reference[scheme].nodes) {
        if (node.text) expect(texts).toContain(node.text);
      }
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} (${scheme})`, async () => {
        const app = await openHeader(scheme, "macos", from);
        await app.waitFor(`id:${from}-frame`);
        const actions: readonly { press?: string; hover?: string; key?: string; waitFor?: string }[] = steps;
        for (const step of actions) {
          if (step.press) await app.press(`id:${step.press}`);
          if (step.hover) await app.hover(`id:${step.hover}`);
          if (step.key) await app.keyboard.press(step.key.toLowerCase());
          if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }
        if (id.startsWith("context-pages-header-return-")) {
          await app.waitUntil(() => probeCount(app, backProbe) === 1);
          expect(probeCount(app, `${backProbe}:/${from}:pages:`)).toBe(1);
          expect(app.shows(`id:${from}-back`)).toBe(false);
          expect(app.shows(`id:${from} >> text:${listLabel}`)).toBe(true);
        } else {
          expect(probeCount(app, backProbe)).toBe(0);
          expect(app.shows(`id:${from}-back`)).toBe(true);
          if (id.endsWith("-hover") || id.endsWith("-focus")) {
            expectReactBox({ id: `${from}-back`, hover: app.viewStyle(`id:${from}-back`)?.backgroundColor ?? null }, {
              id: `${from}-back`, hover: referenceState(reference[scheme], pageBack, "hover"),
            });
          }
        }
      });
    }
  }

  test("passes through non-pages tabs and switches pages at 384 points", async () => {
    const app = await openHeader();
    for (const name of ["no-tab", "other-tab", "at-cutoff", "wide-list"]) {
      const id = `context-pages-header-${name}`;
      expect(app.shows(`id:${id}-frame >> text:${contextPagesHeaderChild}`)).toBe(true);
      expect(app.shows(`id:${id}-label`)).toBe(false);
    }
    expect(app.shows("id:context-pages-header-no-tab")).toBe(false);
    expect(app.shows("id:context-pages-header-other-tab")).toBe(false);
    expect(app.shows("id:context-pages-header-below-cutoff-list-icon")).toBe(true);
    expect(app.shows(`id:context-pages-header-below-cutoff-frame >> text:${contextPagesHeaderChild}`)).toBe(false);
  });

  test("shows the list, trims page names and falls back to the localized untitled name", async () => {
    const app = await openHeader();
    for (const [name, text] of [
      ["list", listLabel],
      ["page", "Design review"],
      ["untitled", "Спільна сторінка"],
      ["no-directory", "Спільна сторінка"],
      ["rtl", "مراجعة التصميم"],
    ]) {
      expect(app.shows(`id:context-pages-header-${name} >> text:${text}`)).toBe(true);
    }
  });

  test("exposes only the back control on compact page headers, with its localized button name", async () => {
    const app = await openHeader();
    for (const { id, props, width } of contextPagesHeaderStates) {
      const back = app.accessibility(`id:${id}-back`);
      if (width < 384 && props.tab?.mode === "pages" && props.tab.targetPath) {
        expect(back?.role).toBe("button");
        expect(back?.name).toBe(backLabel);
        expect(back?.disabled ?? false).toBe(false);
      } else {
        expect(back).toBe(null);
      }
    }
  });

  test("places the back control at the start in RTL and keeps the larger touch target", async () => {
    const app = await openHeader();
    const ltrBack = app.layout(`id:${pageBack}`)!;
    const rtlBack = app.layout("id:context-pages-header-rtl-back")!;
    const rtlLabel = app.layout("id:context-pages-header-rtl-label")!;
    expect(ltrBack.height).toBe(28);
    expect(rtlBack.x).toBeGreaterThan(rtlLabel.x);

    const phone = await openHeader("light", "ios");
    expect(phone.layout(`id:${pageBack}`)?.height).toBe(36);
  });

  test("reveals the full title when the pointer rests on the truncated label", async () => {
    const app = await openHeader();
    const id = "context-pages-header-narrow";
    expect(app.shows(`id:${id}-full-title`)).toBe(false);
    await app.hover(`id:${id}-label`);
    await app.waitFor(`id:${id}-full-title >> text:${contextPagesHeaderLongTitle}`);
    await app.hover(`id:${id}-back`);
    await app.waitFor(`id:${id}-full-title`, { state: "gone" });
  });

  test("with an Arabic interface, an English page title keeps the Back button at the right and its name localized", async () => {
    const state = "context-pages-header-arabic";
    const app = await openHeader("light", "macos", state);
    expect(app.accessibility(`id:${state}-back`)?.name).toBe("العودة إلى \u2068الصفحات المشتركة\u2069");
    expect(app.texts()).toContain("Design review");
    const back = app.layout(`id:${state}-back`);
    const title = app.layout(`id:${state}-label`);
    expect(back).not.toBeNull();
    expect(title).not.toBeNull();
    expect(back?.x ?? 0).toBeGreaterThan(title?.x ?? 0);
    await app.press(`id:${state}-back`);
    expect(probeCount(app, `${backProbe}:/${state}:pages:`)).toBe(1);
    expect(app.texts()).toContain("الصفحات المشتركة");
  });
});
