import { expectReactBox, reactLineHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { markdownLinkStates } from "../../src/ui/markdown-link.states";
import reactDark from "../../units/markdown-link/react.dark.layout.json";
import reactLight from "../../units/markdown-link/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = markdownLinkStates.filter((state) => !state.behaviorOnly);
const behavior = () => openUnit("markdown-link", {}, { behavior: "true" });

describe("MarkdownLink", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every link and code span is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-link", { colorScheme: scheme });
      for (const { id, text } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // Long code paints a chip on each of its lines, so its fill is the text's and not the box's.
        const wraps = id === "md-code-long";
        const fill = (wraps ? app.spanStyle(`text:${text}`) : app.viewStyle(`id:${id}`))?.backgroundColor ?? null;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill }, {
          id, height: reactLineHeight(react.nodes, id, wraps), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-link");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a link is a link and opens its address once", async () => {
    const app = await openUnit("markdown-link");
    expect(app.accessibility("id:md-link-named")?.role).toBe("link");
    await app.press("id:md-link-named");
    expect(probeCount(app, "md-link-named:open:https://example.com/docs/locking")).toBe(1);
  });

  test("plain inline code takes no press; a confirmed file path is a button that opens the file", async () => {
    const app = await behavior();
    expect(app.accessibility("id:md-code-short")?.role ?? null).toBe(null);
    expect(app.accessibility("id:md-code-file")?.role).toBe("button");
    await app.press("id:md-code-file");
    expect(probeCount(app, "md-code-file:open-file:src/lib/cache.ts:/repo/src/lib/cache.ts")).toBe(1);
  });

  test("a loopback link offers the preview button, which opens it once", async () => {
    const app = await behavior();
    expect(app.count("id:md-link-named-preview")).toBe(0);
    expect(app.accessibility("id:md-link-preview-preview")?.name).toBe(t("terminalView.preview.open"));
    await app.press("id:md-link-preview-preview");
    expect(probeCount(app, "md-link-preview:preview:http://localhost:5173/")).toBe(1);
  });

  test("a guest identifier is a button named by the guest's action", async () => {
    const app = await behavior();
    expect(app.accessibility("id:md-link-guest")).toMatchObject({ role: "button", name: "Open ENG-1842 in Linear" });
    await app.press("id:md-link-guest");
    expect(probeCount(app, "md-link-guest:guest:ENG-1842")).toBe(1);
  });
});
