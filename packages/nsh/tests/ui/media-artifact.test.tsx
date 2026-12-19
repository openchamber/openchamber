import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mediaArtifactStates } from "../../src/ui/media-artifact.states";
import reactDark from "../../units/media-artifact/react.dark.layout.json";
import reactLight from "../../units/media-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "media-artifact-audio-pending";
const DOWNLOAD = "media-artifact-rtl-download";
const DISABLED = "media-artifact-disabled-download";
const SAVE_FILE = "Guardar archivo";
const UNPLAYABLE = "This file cannot be played here. Download it to open it in another app.";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

describe("MediaArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has the React height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("media-artifact", { colorScheme: scheme });
      await app.waitFor(`id:${DOWNLOAD}`);
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const state of mediaArtifactStates) {
        const { id, stage, download, props } = state;
        const failed = stage === "same-url" || stage === "rejected-after-metadata";
        const parts = [id, `${id}-frame`, failed ? `${id}-failure` : `${id}-body`];
        if (!failed) parts.push(`${id}-player`);
        if (stage === "ready" || props.sizeBytes !== null) parts.push(`${id}-meta`);
        else expect(app.count(`id:${id}-meta`)).toBe(0);
        if (download) parts.push(`${id}-download`);
        for (const part of parts) {
          const expected = nodes.find((node) => node.testID === part);
          expect(expected).toBeDefined();
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
      const texts = app.texts();
      expect(texts).toContain("0 B");
      expect(texts).toContain("0:02");
      expect(texts).toContain("0:03 · 160 × 90 · 4.0 KB");
      expect(texts).toContain("0:03 · 160 × 90 · 512 B");
      for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names both players and the caller's enabled and disabled download buttons", async () => {
    const app = await openUnit("media-artifact");
    await app.waitFor(`id:${DOWNLOAD}`);
    expect(app.accessibility(`id:${BASE}-player`)).toMatchObject({ role: "group", label: "Field recording.wav" });
    expect(app.accessibility("id:media-artifact-video-ready-player")).toMatchObject({ role: "group", label: "Video sample.webm" });
    expect(app.accessibility(`id:${DOWNLOAD}`)).toMatchObject({ role: "button", label: SAVE_FILE });
    expect(app.accessibility(`id:${DISABLED}`)).toMatchObject({ role: "button", label: SAVE_FILE, disabled: true });

    await app.hover(`id:${DOWNLOAD}`);
    expect(probeCount(app, "media-artifact-rtl:download")).toBe(0);
    await app.press(`id:${DOWNLOAD}`);
    expect(probeCount(app, "media-artifact-rtl:download")).toBe(1);
    await expect(app.press(`id:${DISABLED}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "media-artifact-disabled:download")).toBe(0);
  });

  for (const key of ["enter", "space"]) {
    test(`the download button accepts ${key} once after tab focus`, async () => {
      const app = await openUnit("media-artifact");
      await app.waitFor(`id:${DOWNLOAD}`);
      await app.keyboard.press("tab");
      expect(probeCount(app, "media-artifact-rtl:download")).toBe(0);
      await app.keyboard.press(key);
      expect(probeCount(app, "media-artifact-rtl:download")).toBe(1);
      expect(probeCount(app, "media-artifact-disabled:download")).toBe(0);
    });
  }

  test("a failed request receives the replacement source and restores time, speed and playing after metadata", async () => {
    const app = await openUnit("media-artifact", {}, { mediaScenario: "renewed" });
    await app.press("id:media-report-error");
    await app.waitUntil(() => probeCount(app, "resume:123:1.5:true") === 1);
    expect(probeCount(app, `${BASE}:renew`)).toBe(1);
    expect(probeCount(app, "source:media-renewed")).toBe(1);
    expect(app.texts()).toContain("3:00 · 0 B");
    expect(app.shows(`id:${BASE}-player`)).toBe(true);
    expect(app.texts()).not.toContain(UNPLAYABLE);

    await app.press("id:media-report-error");
    await app.waitFor(`id:${BASE}-failure-description`);
    expect(probeCount(app, `${BASE}:renew`)).toBe(1);
    expect(probeCount(app, "resume:123:1.5:true")).toBe(1);
    expect(app.texts()).toContain("3:00 · 0 B");
    expect(app.texts()).toContain(UNPLAYABLE);
    expect(app.shows(`id:${BASE}-player`)).toBe(false);
  });

  for (const scenario of ["same-url", "rejected"]) {
    test(`shows the download fallback when renewal is ${scenario}`, async () => {
      const app = await openUnit("media-artifact", {}, { mediaScenario: scenario });
      await app.press("id:media-report-error");
      await app.waitFor(`id:${BASE}-failure-description`);
      expect(probeCount(app, `${BASE}:renew`)).toBe(1);
      expect(app.texts()).toContain(UNPLAYABLE);
      expect(app.shows(`id:${BASE}-player`)).toBe(false);
    });
  }
});
