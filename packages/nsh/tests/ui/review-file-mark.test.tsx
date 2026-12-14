import { describe, expect, test } from "nsh/test";

import { reviewFileMarkStates } from "../../src/ui/review-file-mark.states";
import interactions from "../../units/review-file-mark/interactions.json";
import reactDark from "../../units/review-file-mark/react.dark.layout.json";
import reactLight from "../../units/review-file-mark/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import type { ReferenceDump } from "../helpers/react-reference";
import { expectReferenceBoxes } from "../helpers/react-reference";

type ReferenceNode = ReferenceDump["nodes"][number] & { text: string | null };

const reference = { light: reactLight, dark: reactDark };
const warning = "المواضيع غير متاحة؛ قد تكون مفقودة هنا.";
const singleton = "1 تعليق مفتوح";
const plural = (count: number) => `التعليقات المفتوحة: ${count}`;
const mark = (name: string) => `id:review-file-mark-${name}`;

describe("ReviewFileMark", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's rendering, height and fill in ${scheme}`, async () => {
      const app = await openUnit("review-file-mark", { colorScheme: scheme });
      await app.waitFor(mark("warning"));
      for (const { id, mark: appearance } of reviewFileMarkStates) {
        expect(reference[scheme].nodes.some((node: ReferenceNode) => node.testID === `${id}-frame`)).toBe(true);
        expect(reference[scheme].nodes.some((node: ReferenceNode) => node.testID === id)).toBe(appearance !== "none");
        expect(app.count(`id:${id}`)).toBe(appearance === "none" ? 0 : 1);
      }
      expectReferenceBoxes(app, reference[scheme]);
    });
  }

  test("shows the initials in the same marks as React", async () => {
    const app = await openUnit("review-file-mark");
    await app.waitFor(mark("warning"));
    const texts: ReferenceNode[] = reference.light.nodes.filter((node: ReferenceNode) => node.text);
    expect(texts.length).toBeGreaterThan(0);
    for (const node of texts) expect(app.count(`id:${node.testID} >> text:${node.text}`)).toBe(1);
  });

  test("counts only visible threads and drafts on the exact file, separately from distinct authors", async () => {
    const app = await openUnit("review-file-mark");
    await app.waitFor(mark("warning"));
    for (const name of ["no-context", "loading", "empty", "filtered-out", "stale-empty"]) {
      expect(app.count(mark(name))).toBe(0);
    }

    for (const name of ["one-thread", "one-draft"]) {
      expect(app.accessibility(mark(name))).toMatchObject({ role: "image", name: singleton });
      expect(app.layout(mark(name))?.width).toBe(16);
    }
    for (const name of ["same-author", "unknown-author", "two-authors", "stale-comments"]) {
      expect(app.accessibility(mark(name))).toMatchObject({ role: "image", name: plural(2) });
    }
    expect(app.count(`${mark("same-author")} >> text:R`)).toBe(1);
    expect(app.count(`${mark("same-author")} >> text:W`)).toBe(0);
    expect(app.count(`${mark("unknown-author")} >> text:?`)).toBe(1);
    expect(app.layout(mark("same-author"))?.width).toBe(16);
    expect(app.layout(mark("unknown-author"))?.width).toBe(16);
    expect(app.layout(mark("two-authors"))?.width).toBe(28);
    expect(app.layout(mark("stale-comments"))?.width).toBe(28);
    expect(app.accessibility(mark("warning"))?.name).toBe(warning);
    expect(app.accessibility(mark("warning"))?.role ?? null).toBeNull();
    expect(app.layout(mark("warning"))?.height).toBe(14);
  });

  test("caps avatars at three, keeps the draft author first, and mirrors the stack without shrinking it", async () => {
    const app = await openUnit("review-file-mark");
    await app.waitFor(mark("warning"));
    for (const name of ["capped", "narrow", "rtl"]) {
      expect(app.accessibility(mark(name))).toMatchObject({ role: "image", name: plural(5) });
      expect(app.layout(mark(name))?.width).toBe(40);
      expect(app.count(`${mark(name)} >> text:A`)).toBe(1);
      expect(app.count(`${mark(name)} >> text:Z`)).toBe(0);
    }
    const ltr = app.layout(mark("capped"))!;
    const rtl = app.layout(mark("rtl"))!;
    expect(app.layout(`${mark("capped")} >> text:A`)!.x).toBeLessThan(ltr.x + ltr.width / 2);
    expect(app.layout(`${mark("rtl")} >> text:A`)!.x).toBeGreaterThan(rtl.x + rtl.width / 2);
  });

  for (const { id, from, steps } of interactions) {
    test(`opens and dismisses ${id} with the pointer`, async () => {
      const app = await openUnit("review-file-mark", { platform: "linux", clock: {} });
      await app.waitFor(`id:${from}`);
      const title = from === "review-file-mark-warning" ? warning : plural(5);
      const tooltip = `text:${title}`;
      expect(app.count(tooltip)).toBe(0);
      await app.hover(`id:${steps[0].hover}`);
      await app.waitFor(tooltip);
      await app.hover(`id:${steps[1].hover}`);
      await app.waitFor(tooltip, { state: "gone" });
      expect(app.accessibility(`id:${from}`)?.name).toBe(title);
    });
  }
});
