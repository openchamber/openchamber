import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fontArtifactStates } from "../../src/ui/font-artifact.states";
import interactions from "../../units/font-artifact/interactions.json";
import reactDark from "../../units/font-artifact/react.dark.layout.json";
import reactLight from "../../units/font-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const ready = "font-artifact-ready";
const failed = "font-artifact-failed";
const loading = "font-artifact-loading-loading";
const loadingLabel = "Wird geladen";

describe("FontArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the preview, metadata and active panel have React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("font-artifact", { colorScheme: scheme });
      await app.waitFor(`id:${ready}-scroll`);
      await app.waitFor(`id:${failed}-failed`);
      for (const { id, source, props } of fontArtifactStates) {
        const panel = source === "valid" ? "scroll" : source === "invalid" ? "failed" : "loading";
        const ids = [`${id}-frame`, id, `${id}-${panel}`];
        if (props.name || props.sizeBytes !== null) ids.push(`${id}-meta`);
        for (const part of ids) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === part);
          expect(expected).toBeDefined();
          expectReactBox({
            id: part,
            height: app.layout(`id:${part}`)?.height,
            fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null,
          }, { id: part, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows the real font in each specimen size, the glyph rows and translated copy", async () => {
    const app = await openUnit("font-artifact");
    await app.waitFor(`id:${ready}-glyph-0`);
    await app.waitFor(`id:${loading}-label`);
    const texts = app.texts();
    const sample = "Franz jagt im komplett verwahrlosten Taxi quer durch Bayern";
    expect(texts).toContain(sample);
    expect(texts).toContain("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(texts).toContain("abcdefghijklmnopqrstuvwxyz");
    expect(texts).toContain("0123456789 .,;:!?&@#%()[]{}<>+-=/\\*\"'");
    const specimen = app.spanStyle(`id:${ready}-text-48 >> text:${sample}`);
    expect(specimen.fontFamily).toContain("Liberation Sans");
    for (const size of [48, 32, 24, 18, 14]) {
      expect(app.spanStyle(`id:${ready}-text-${size} >> text:${sample}`).fontSize).toBe(size);
      expect(app.spanStyle(`id:${ready}-size-${size} >> text:${size}`).fontFamily).not.toBe(specimen.fontFamily);
      expect(texts).toContain(String(size));
    }
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a font whose address the app may not read is drawn from the bytes the file loader gives", async () => {
    const app = await openUnit("font-artifact", {}, { source: "bytes" });
    await app.waitFor("id:font-artifact-bytes-glyph-0");
    expect(app.count("id:font-artifact-bytes-failed")).toBe(0);
    expect(probeCount(app, "load:fonts/Specimen.ttf")).toBe(1);
  });

  test("invalid font data shows a translated error while zero and unknown sizes keep their meaning", async () => {
    const app = await openUnit("font-artifact");
    await app.waitFor(`id:${failed}-failed-description`);
    await app.waitFor(`id:${loading}-label`);
    expect(app.count(`id:${failed}-scroll`)).toBe(0);
    expect(app.count(`id:${failed}-loading`)).toBe(0);
    expect(app.texts()).toContain("Diese Schrift konnte nicht geladen werden.");
    expect(app.texts()).toContain("Specimen.ttf · 0 B");
    expect(app.texts()).toContain("Pending.ttf");
    expect(app.count("id:font-artifact-empty-meta-meta")).toBe(0);
  });

  test("names the live region before showing the spinner or loading label", async () => {
    const app = await openUnit("font-artifact", { clock: {} });
    expect(app.accessibility(`id:${loading}`)?.label).toBeDefined();
    await app.wait(199);
    expect(app.count(`id:${loading}-spinner`)).toBe(0);
    expect(app.count(`id:${loading}-label`)).toBe(0);
    await app.wait(1);
    for (const { steps } of interactions) {
      for (const { waitFor } of steps) await app.waitFor(`id:${waitFor}`);
    }
    expect(app.shows(`id:${loading}-spinner`)).toBe(true);
    expect(app.accessibility(`id:${loading}`)?.label).toBe(loadingLabel);
  });

  test("the narrow specimen scrolls while its metadata stays fixed, and the RTL row mirrors", async () => {
    const app = await openUnit("font-artifact");
    const narrow = "font-artifact-narrow";
    const rtl = "font-artifact-rtl";
    await app.waitFor(`id:${narrow}-text-48`);
    await app.waitFor(`id:${rtl}-text-48`);
    const metaY = app.layout(`id:${narrow}-meta`)!.y;
    const sampleY = app.layout(`id:${narrow}-text-48`)!.y;
    await app.scroll(`id:${narrow}-scroll`, 48);
    expect(app.layout(`id:${narrow}-meta`)?.y).toBe(metaY);
    expect(app.layout(`id:${narrow}-text-48`)!.y).toBeLessThan(sampleY);
    expect(app.layout(`id:${rtl}-size-48`)!.x).toBeGreaterThan(app.layout(`id:${rtl}-text-48`)!.x);
  });
});
