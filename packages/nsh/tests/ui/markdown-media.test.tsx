import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PHOTO, REMOTE, SELECTED, WIDE, markdownMediaStates } from "../../src/ui/markdown-media.states";
import reactDark from "../../units/markdown-media/react.dark.layout.json";
import reactLight from "../../units/markdown-media/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceDump } from "../helpers/react-reference";

const id = (name: string) => `markdown-media-${name}`;
const selector = (name: string) => `id:${id(name)}`;
const openCase = (name: string, params: Record<string, string> = {}) => openUnit("markdown-media", {}, { case: id(name), decoded: "true", ...params });
type References = { light: ReferenceDump; dark: ReferenceDump };
const references: References = { light: reactLight, dark: reactDark };
const textReference: { nodes: { testID?: string | null; text?: string | null }[] } = reactLight;

// React's capture asks github.com for this clip, gets no video and falls back to its label. A test has no network, so the player stays.
const isUnreachableClip = (testID: string | null | undefined) => testID?.startsWith(id("bare-document")) ?? false;

describe("Markdown media", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's media heights and fills in ${scheme}`, async () => {
      const app = await openUnit("markdown-media", { colorScheme: scheme });
      const react = references[scheme];
      for (const state of markdownMediaStates) {
        expect(react.nodes.some((node) => node.testID === state.id)).toBe(true);
      }
      const nodes = react.nodes.filter((node) => node.testID?.startsWith("markdown-media-"));
      expect(nodes.length).toBeGreaterThan(markdownMediaStates.length);
      for (const { testID, bounds, background } of nodes) {
        await app.waitUntil(() => app.layout(`id:${testID}`) !== null);
        expectReactBox({
          id: testID, height: app.layout(`id:${testID}`)?.height,
          fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
        }, { id: testID, height: bounds.height, fill: background });
      }
    });
  }

  test("draws the reference labels and prose", async () => {
    const app = await openUnit("markdown-media");
    const texts = textReference.nodes.flatMap(({ testID, text }) => text && !isUnreachableClip(testID) ? [text] : []);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(app.texts()).toContain(text);
  });

  test("never reads a remote image and exposes its original address on click or Return", async () => {
    for (const input of ["press", "enter"]) {
      const app = await openCase("external", { observe: "true" });
      expect(app.accessibility(selector("external-label"))?.role).toBe("link");
      expect(app.accessibility(selector("external-label"))?.name).toBe("architecture.png");
      expect(app.count(selector("external-image"))).toBe(0);
      expect(probeCount(app, `${id("external")}:resolve:${REMOTE}`)).toBe(0);
      if (input === "press") await app.press(selector("external-label"));
      else {
        await app.keyboard.press("tab");
        await app.keyboard.press("space");
        expect(probeCount(app, id("external"))).toBe(0);
        await app.keyboard.press("enter");
      }
      await app.waitFor(selector("external-opened"));
      expect(probeCount(app, id("external"))).toBe(1);
      expect(probeCount(app, `${id("external")}:link:${REMOTE}`)).toBe(1);
    }
  });

  test("linked and credential-bearing images have no nested link or image request", async () => {
    for (const name of ["linked", "signed"]) {
      const app = await openCase(name, { observe: "true" });
      expect(app.shows(selector(`${name}-label`))).toBe(true);
      expect(app.accessibility(selector(`${name}-label`))?.role).not.toBe("link");
      expect(app.count(selector(`${name}-image`))).toBe(0);
      expect(probeCount(app, id(name))).toBe(0);
      if (name === "signed") expect(probeCount(app, `${id(name)}:copy:`)).toBe(1);
    }
  });

  test("empty and incomplete image and video sources leave no placeholder", async () => {
    const app = await openUnit("markdown-media");
    for (const name of ["empty", "incomplete", "video-empty"]) {
      expect(app.count(selector(`${name}-label`))).toBe(0);
      expect(app.count(selector(`${name}-image`))).toBe(0);
      expect(app.count(selector(`${name}-video`))).toBe(0);
    }
  });

  test("waiting for settlement and proximity registers the source before reading it once", async () => {
    const app = await openCase("unsettled", { observe: "true", far: "true" });
    expect(app.shows(selector("unsettled-label"))).toBe(true);
    expect(probeCount(app, `${id("unsettled")}:register:${PHOTO}`)).toBe(1);
    expect(probeCount(app, `${id("unsettled")}:resolve:${PHOTO}`)).toBe(0);
    await app.press(selector("unsettled-activate"));
    expect(probeCount(app, `${id("unsettled")}:resolve:${PHOTO}`)).toBe(0);
    await app.press(selector("unsettled-near"));
    await app.waitFor(selector("unsettled-image"));
    expect(probeCount(app, `${id("unsettled")}:resolve:${PHOTO}`)).toBe(1);
  });

  test("passes the original sanitized source to the owner and copy binding", async () => {
    const app = await openCase("ready", { observe: "true" });
    await app.waitFor(selector("ready-image"));
    await app.waitUntil(() => probeCount(app, `${id("ready")}:copy:${PHOTO}`) === 1);
    expect(probeCount(app, `${id("ready")}:resolve:${PHOTO}`)).toBe(1);
    expect(app.accessibility(selector("ready-image"))?.role).toBe("image");
    expect(app.accessibility(selector("ready-image"))?.name).toBe("Architecture diagram");
  });

  test("a source that has not decoded shows its name and no picture", async () => {
    const app = await openCase("ready", { observe: "true", decoded: "false" });
    await app.waitUntil(() => probeCount(app, `${id("ready")}:resolve:${PHOTO}`) === 1);
    expect(app.shows(selector("ready-label"))).toBe(true);
    expect(app.count(selector("ready-image"))).toBe(0);
  });

  test("aborting a pending read leaves it without an image", async () => {
    const app = await openCase("loading", { observe: "true" });
    expect(app.texts()).toContain(PHOTO);
    await app.waitUntil(() => probeCount(app, `${id("loading")}:resolve:${PHOTO}`) === 1);
    await app.press(selector("loading-cancel"));
    await app.waitUntil(() => probeCount(app, `${id("loading")}:abort:${PHOTO}`) === 1);
    expect(app.count(selector("loading-image"))).toBe(0);
  });

  test("a failed chat or document image keeps its filename and the failure tooltip", async () => {
    for (const name of ["failed", "document-failed"]) {
      const app = await openCase(name);
      await app.waitFor(selector(`${name}-label`));
      expect(app.texts()).toContain(PHOTO);
      await app.hover(selector(`${name}-label`));
      await app.waitUntil(() => app.texts().includes("Image couldn't load"));
      expect(app.count(selector(`${name}-image`))).toBe(0);
    }
  });

  test("picture candidates respect document mode, current theme and fallback", async () => {
    for (const [name, selected, fallback] of [["picture-selected", 1, 1], ["picture-fallback", 0, 1], ["picture-pending", 1, 1], ["picture-chat", 0, 0]] as const) {
      const app = await openCase(name, { observe: "true" });
      await app.waitFor(selector(`${name}-${fallback ? "image" : "label"}`));
      expect(probeCount(app, `${id(name)}:resolve:${SELECTED}`)).toBe(selected);
      expect(probeCount(app, `${id(name)}:resolve:${PHOTO}`)).toBe(fallback);
    }
  });

  test("a selected source draws a picture with an alt-only fallback", async () => {
    const app = await openCase("picture-alt", { observe: "true" });
    await app.waitUntil(() => app.layout(selector("picture-alt-image"))?.height === 48);
    expect(app.accessibility(selector("picture-alt-image"))?.name).toBe("Architecture");
    expect(probeCount(app, `${id("picture-alt")}:resolve:${SELECTED}`)).toBe(1);
    expect(probeCount(app, `${id("picture-alt")}:resolve:${PHOTO}`)).toBe(0);
  });

  test("a gallery press, Return or Space opens the named image once", async () => {
    for (const input of ["press", "enter", "space"]) {
      const app = await openCase("gallery");
      await app.waitFor(selector("gallery-gallery"));
      expect(app.accessibility(selector("gallery-gallery"))?.role).toBe("button");
      expect(app.accessibility(selector("gallery-gallery"))?.name).toBe(PHOTO);
      if (input === "press") await app.press(selector("gallery-gallery"));
      else {
        await app.keyboard.press("tab");
        await app.keyboard.press(input);
      }
      await app.waitFor(selector("gallery-opened"));
      expect(probeCount(app, id("gallery"))).toBe(1);
      expect(probeCount(app, `${id("gallery")}:gallery:${PHOTO}:0:1`)).toBe(1);
    }
  });

  test("only a fully decoded image-only paragraph joins the row", async () => {
    const app = await openUnit("markdown-media", {}, { decoded: "true" });
    await app.waitFor(selector("row-ready-second-image"));
    expect(app.layout(selector("row-ready-first-media"))?.y).toBe(app.layout(selector("row-ready-second-media"))?.y);
    expect(app.layout(selector("row-ready-first-media"))?.height).toBe(app.layout(selector("row-ready-second-media"))?.height);
    expect(app.texts()).toContain(PHOTO);
    expect(app.texts()).toContain(WIDE);
    expect(app.count(selector("row-waiting-first-image"))).toBe(0);
    expect(app.count(selector("row-waiting-second-image"))).toBe(0);
  });

  test("opens the selected picture at its own index in the gallery", async () => {
    const app = await openCase("gallery-pair", { observe: "true" });
    await app.waitFor(selector("gallery-pair-first-gallery"));
    await app.waitFor(selector("gallery-pair-second-gallery"));
    await app.press(selector("gallery-pair-second-gallery"));
    await app.waitFor(selector("gallery-pair-opened"));
    expect(probeCount(app, `${id("gallery-pair")}:gallery:${WIDE}:1:2`)).toBe(1);
    expect(probeCount(app, `${id("gallery-pair")}:refresh:${PHOTO}`)).toBe(1);
    expect(probeCount(app, `${id("gallery-pair")}:refresh:${WIDE}`)).toBe(1);
  });

  test("unavailable local video stays a label, linked video stays inert and prose is not promoted", async () => {
    const app = await openUnit("markdown-media");
    for (const name of ["video-pending", "video-linked", "video-failed"]) {
      expect(app.shows(selector(`${name}-label`))).toBe(true);
      expect(app.count(selector(`${name}-video`))).toBe(0);
    }
    expect(app.count(selector("bare-chat-video"))).toBe(0);
  });
});
