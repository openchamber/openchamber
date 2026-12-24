import { expectReactBox, reactLineHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownBodyComponentsStates } from "../../src/ui/markdown-body-components.states";
import reactDark from "../../units/markdown-body-components/react.dark.layout.json";
import reactLight from "../../units/markdown-body-components/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...markdownBodyComponentsStates];

describe("MarkdownBodyComponents", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-body-components", { colorScheme: scheme });
      for (const state of states) {
        const parts = [state.id, `${state.id}-label`, `${state.id}-paragraph`];
        const expected = react.nodes.find((node: { testID: string | null }) => parts.includes(node.testID ?? ""));
        const id = expected?.testID ?? state.id;
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: reactLineHeight(react.nodes, id), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-body-components");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("exported media become their alt, title or file name, and sources disappear", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.texts()).toContain("Architecture diagram");
    expect(app.texts()).toContain("diagram-final-version.png");
    expect(app.texts()).toContain("demo-recording.mp4");
    expect(app.texts()).toContain("Demo recording");
    expect(app.count("id:markdown-body-components-source")).toBe(0);
  });

  test("an exported paragraph holding only a bare video link becomes the video's file name", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.shows("id:markdown-body-components-paragraph-video-media")).toBe(true);
    expect(app.texts()).toContain("release-walkthrough.mp4");
    expect(app.texts()).not.toContain("https://cdn.example.com/media/release-walkthrough.mp4");
    expect(app.texts()).toContain("A paragraph copied as plain text.");
    expect(app.texts()).toContain("bun run dev");
  });

  test("strong text is bold in the markdown bold color", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.spanStyle("text:Bold words").fontWeight).toBe(700);
  });

  test("a summary is an expandable control whose arrow turns when open", async () => {
    const app = await openUnit("markdown-body-components");
    const summary = app.accessibility("id:markdown-body-components-summary");
    expect({ role: summary?.role, expanded: summary?.expanded }).toEqual({ role: "button", expanded: false });
    expect(app.accessibility("id:markdown-body-components-summary-open")?.expanded).toBe(true);
  });

  test("pressing a summary opens and closes its details, as the native disclosure does", async () => {
    const app = await openUnit("markdown-body-components");
    await app.press("id:markdown-body-components-summary");
    expect(app.accessibility("id:markdown-body-components-summary")?.expanded).toBe(true);
    await app.press("id:markdown-body-components-summary");
    expect(app.accessibility("id:markdown-body-components-summary")?.expanded).toBe(false);
    await app.press("id:markdown-body-components-summary-open");
    expect(app.accessibility("id:markdown-body-components-summary-open")?.expanded).toBe(false);
  });

  test("an export names media by the original source over the resolved one", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.texts()).toContain("settings-panel.png");
    expect(app.texts()).toContain("onboarding.webm");
    expect(app.texts().some((text) => text.startsWith("blob:"))).toBe(false);
  });

  test("an exported paragraph whose only link is not a video keeps the link text", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.texts()).toContain("https://example.com/docs/setup");
    expect(app.count("id:markdown-body-components-paragraph-link-copy-media")).toBe(0);
  });

  test("outside an export, media and paragraphs are drawn by the markdown media components", async () => {
    const app = await openUnit("markdown-body-components");
    expect(app.count("id:markdown-body-components-source-inline")).toBe(0);
    expect(app.texts()).toContain("A paragraph shown in the chat.");
  });
});
