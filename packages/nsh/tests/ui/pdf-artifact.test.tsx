import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { PDF_DOWNLOAD_KEY, pdfArtifactStates } from "../../src/ui/pdf-artifact.states";
import reactDark from "../../units/pdf-artifact/react.dark.layout.json";
import reactLight from "../../units/pdf-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...pdfArtifactStates];
const SRC = states[0].props.src;

const textOf = (app: Awaited<ReturnType<typeof openUnit>>, id: string) => app.accessibility(`id:${id}`)?.name ?? "";

describe("PdfArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pdf-artifact", { colorScheme: scheme });
      await app.waitFor("id:pdf-artifact-pages-page-0");
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("pdf-artifact-")) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-pages-page-0");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a runtime without a PDF viewer gets the pages from the reader, not an empty frame", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-pages-page-2");
    expect(app.count("id:pdf-artifact-pages-webview")).toBe(0);
    expect(probeCount(app, `pdf-artifact-pages:open:${SRC}`)).toBe(1);
    const texts = app.texts().join("\n");
    expect(texts).toContain(t("filesView.artifact.pdf.pagesPlural", { pages: 3 }));
    expect(texts).toContain("2.0 KB");
    const page = app.accessibility("id:pdf-artifact-pages-page-0");
    expect({ role: page?.role, name: page?.name }).toEqual({
      role: "image", name: t("filesView.artifact.pdf.pageLabel", { page: 1, name: "book.pdf" }),
    });
  });

  test("a PDF the reader cannot read says so and offers the download", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-unreadable-message");
    expect(app.texts()).toContain(t("filesView.artifact.pdf.loadFailed"));
    expect(app.accessibility("id:pdf-artifact-unreadable-download")?.name).toBe(t(PDF_DOWNLOAD_KEY));
    await app.press("id:pdf-artifact-unreadable-download");
    expect(probeCount(app, "pdf-artifact-unreadable:download")).toBe(1);
  });

  test("a read that fails is not blamed on the PDF", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-read-failed-message");
    expect(textOf(app, "pdf-artifact-read-failed-message")).toBe(t("filesView.error.readFileFailed"));
    expect(app.shows("id:pdf-artifact-read-failed-download")).toBe(true);
  });

  test("a PDF still opening shows the loading row", async () => {
    const app = await openUnit("pdf-artifact");
    expect(app.shows("id:pdf-artifact-loading-loading")).toBe(true);
    expect(app.count("id:pdf-artifact-loading-page-0")).toBe(0);
  });

  test("the zoom buttons step the page and the percentage follows them", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-pages-page-0");
    const percent = () => textOf(app, "pdf-artifact-pages-actual");
    const label = () => app.texts().filter((text) => text.endsWith("%"));
    expect(app.accessibility("id:pdf-artifact-pages-zoom-in")?.name).toBe(t("filesView.artifact.pdf.zoomIn"));
    expect(app.accessibility("id:pdf-artifact-pages-zoom-out")?.disabled).toBe(true);
    expect(app.accessibility("id:pdf-artifact-pages-fit")?.name).toBe(t("filesView.artifact.pdf.fitTitle"));
    expect(label()).toContain("46%");
    expect(percent()).toBe(t("filesView.artifact.pdf.actualTitle"));
    await app.press("id:pdf-artifact-pages-zoom-in");
    await app.waitUntil(() => label().includes("58%"));
    expect(app.accessibility("id:pdf-artifact-pages-zoom-out")?.disabled).toBe(false);
    expect(app.layout("id:pdf-artifact-pages-page-0")?.width).toBe(473);
    await app.press("id:pdf-artifact-pages-actual");
    await app.waitUntil(() => label().includes("100%"));
    await app.press("id:pdf-artifact-pages-fit");
    await app.waitUntil(() => label().includes("46%"));
    expect(app.layout("id:pdf-artifact-pages-page-0")?.width).toBe(378);
  });

  test("the Fit chip is pressed only while the page fits the panel", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-pages-page-0");
    expect(app.accessibility("id:pdf-artifact-pages-fit")).toMatchObject({ role: "button", pressed: "true" });
    await app.press("id:pdf-artifact-pages-zoom-in");
    await app.waitUntil(() => app.accessibility("id:pdf-artifact-pages-fit")?.pressed === "false");
    await app.press("id:pdf-artifact-pages-fit");
    await app.waitUntil(() => app.accessibility("id:pdf-artifact-pages-fit")?.pressed === "true");
    expect(app.accessibility("id:pdf-artifact-pages-zoom-out")?.disabled).toBe(true);
  });

  test("Tab skips the disabled Zoom out and Return on Zoom in steps the page", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-pages-page-0");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitUntil(() => app.texts().includes("58%"));
    expect(app.layout("id:pdf-artifact-pages-page-0")?.width).toBe(473);
  });

  test("a disabled zoom button takes no press", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-small-page-page-0");
    const width = app.layout("id:pdf-artifact-small-page-page-0")?.width;
    await expect(app.press("id:pdf-artifact-small-page-zoom-out")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press("id:pdf-artifact-small-page-actual")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.layout("id:pdf-artifact-small-page-page-0")?.width).toBe(width);
  });

  test("the opened document is destroyed once the viewer goes away", async () => {
    const app = await openUnit("pdf-artifact", {}, { unmount: "1" });
    await app.waitFor("id:pdf-artifact-pages-page-2");
    expect(probeCount(app, "pdf-artifact-pages:destroy")).toBe(0);
    await app.press("id:pdf-artifact-unmount");
    await app.waitUntil(() => probeCount(app, "pdf-artifact-pages:destroy") === 1);
    expect(app.count("id:pdf-artifact-pages-page-0")).toBe(0);
    expect(probeCount(app, "pdf-artifact-viewer:destroy")).toBe(0);
  });

  test("a page fit already draws at its own size leaves the percentage disabled", async () => {
    const app = await openUnit("pdf-artifact");
    await app.waitFor("id:pdf-artifact-small-page-page-0");
    expect(app.accessibility("id:pdf-artifact-small-page-actual")?.disabled).toBe(true);
  });

  test("a runtime with a PDF viewer keeps the frame and never opens the reader", async () => {
    const app = await openUnit("pdf-artifact");
    expect(app.count("id:pdf-artifact-viewer-webview")).toBe(1);
    expect(probeCount(app, `pdf-artifact-viewer:open:${SRC}`)).toBe(0);
    expect(app.count("id:pdf-artifact-viewer-meta")).toBe(0);
  });
});
