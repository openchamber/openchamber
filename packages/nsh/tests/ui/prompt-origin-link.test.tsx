import { describe, expect, test } from "nsh/test";

import { promptOriginLinkStates } from "../../src/ui/prompt-origin-link.states";
import interactions from "../../units/prompt-origin-link/interactions.json";
import reactDark from "../../units/prompt-origin-link/react.dark.layout.json";
import reactLight from "../../units/prompt-origin-link/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "prompt-origin-link";
const base = `id:${unit}-base`;
const unknown = "別のセッションから";
type LinkReferenceNode = ReferenceNode & { text: string | null; states: { hover: { color: string } } };
const references = { light: reactLight, dark: reactDark };

describe("PromptOriginLink", () => {
  for (const scheme of ["light", "dark"] as const) {
    const reference: { nodes: LinkReferenceNode[] } = references[scheme];
    test(`matches React's layout and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(base);
      for (const { id, origin, liveTitle } of promptOriginLinkStates) {
        expect(reference.nodes.find((node) => node.testID === id)?.text).toBe(liveTitle ?? (origin.title || unknown));
        expect(reference.nodes.some((node) => node.testID === `${id}-frame`)).toBe(true);
      }
      expectHeightsAndFills(app, reference);
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme });
        await app.waitFor(`id:${from}`);
        const referenceNode = reference.nodes.find((node) => node.testID === from);
        if (!referenceNode?.text) throw new Error(`Missing React link text: ${from}`);
        const span = `id:${from} >> text:${referenceNode.text}`;
        const styleBefore = headless(app) ? app.spanStyle(span) : null;
        if (styleBefore) expect(styleBefore.underline).toBe(false);
        let openedSession: string | undefined;
        for (const step of steps) {
          if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
          else if ("press" in step && step.press) await app.press(`id:${step.press}`);
          else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
          else if ("waitFor" in step && step.waitFor) {
            await app.waitFor(`id:${step.waitFor}`);
            openedSession = step.waitFor.slice(`${unit}-opened-`.length);
          }
        }
        if (openedSession) {
          expect(probeCount(app, `open:${openedSession}:null`)).toBe(1);
        } else {
          expect(probeCount(app, "open:saved:null")).toBe(0);
          expect(probeCount(app, "open:unknown:null")).toBe(0);
          if (styleBefore) {
            expect(app.spanStyle(span)).toMatchObject({
              underline: true,
              color: referenceNode?.states.hover.color,
            });
          }
        }
        expect(probeCount(app, "parent")).toBe(0);
      });
    }
  }

  test("every origin is an enabled button named by its full visible title or the fallback", async () => {
    const app = await openUnit(unit);
    await app.waitFor(base);
    for (const { id, origin, liveTitle } of promptOriginLinkStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "button", name: liveTitle ?? (origin.title || unknown), disabled: false,
      });
      await app.press(`id:${id}`);
      expect(probeCount(app, `open:${origin.sessionID}:null`)).toBe(1);
    }
    expect(probeCount(app, "parent")).toBe(0);
  });

  test("keeps the language's word order when the title has only a suffix", async () => {
    const app = await openUnit(unit, {}, { locale: "tr" });
    await app.waitFor(base);
    const texts = app.texts();
    const titleIndex = texts.indexOf("Source session");
    expect(titleIndex).toBeGreaterThanOrEqual(0);
    expect(texts[titleIndex + 1]).toBe(" oturumundan");
    expect(app.count(`id:${unit}-base-before`)).toBe(0);
    expect(app.accessibility(`id:${unit}-unknown`)?.name).toBe("Başka bir oturumdan");
  });

  test("mirrors the attribution around the title in the RTL frame", async () => {
    const app = await openUnit(unit);
    await app.waitFor(base);
    const x = (id: string) => app.layout(`id:${unit}-${id}`)?.x ?? Number.NaN;
    expect(x("base-before")).toBeLessThan(x("base"));
    expect(x("base")).toBeLessThan(x("base-after"));
    expect(x("rtl-before")).toBeGreaterThan(x("rtl"));
    expect(x("rtl")).toBeGreaterThan(x("rtl-after"));
  });

  test("the truncated title still shows in full on hover", async () => {
    const app = await openUnit(unit);
    await app.waitFor(base);
    const narrow = promptOriginLinkStates.find(({ id }) => id === `${unit}-narrow`);
    const title = narrow?.origin.title;
    expect(title).toBeTruthy();
    const copiesOfTitle = () => app.texts().filter((text) => text === title).length;
    const atRest = copiesOfTitle();
    await app.hover(`id:${unit}-narrow`);
    await app.waitUntil(() => copiesOfTitle() === atRest + 1);
    await app.hover(`id:${unit}-unknown`);
    await app.waitUntil(() => copiesOfTitle() === atRest);
  });
});
