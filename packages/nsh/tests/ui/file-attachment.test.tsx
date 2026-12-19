import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { fileAttachmentStates } from "../../src/ui/file-attachment.states";
import reactDark from "../../units/file-attachment/react.dark.layout.json";
import reactLight from "../../units/file-attachment/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = fileAttachmentStates.flatMap((state) => {
  if (state.kind === "editor") return [state.id, `${state.id}-selection`, `${state.id}-pin`, `${state.id}-selection-label`];
  return [
    state.id,
    ...state.files.flatMap((_file, index) =>
      state.compact
        ? [`${state.id}-tile-${index}`, `${state.id}-tile-${index}-name`, `${state.id}-tile-${index}-kind`]
        : [`${state.id}-file-${index}`, `${state.id}-file-${index}-name`]),
  ];
});

describe("FileAttachment", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("file-attachment", { colorScheme: scheme });
      for (const id of partIds) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("file-attachment");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a text chip opens its popup once", async () => {
    const app = await openUnit("file-attachment");
    expect(app.accessibility("id:files-grid-file-0")).toMatchObject({ role: "button", label: "notes.txt" });
    await app.press("id:files-grid-file-0");
    expect(probeCount(app, "files-grid:popup:notes.txt")).toBe(1);
  });

  test("a compact text chip is a button and opens the same popup", async () => {
    const app = await openUnit("file-attachment");
    expect(app.accessibility("id:files-compact-tile-0")).toMatchObject({ role: "button", label: "notes.txt" });
    await app.press("id:files-compact-tile-0");
    expect(probeCount(app, "files-compact:open:popup")).toBe(1);
  });

  test("a compact pdf sent inline opens its document, and a compact image opens its preview", async () => {
    const app = await openUnit("file-attachment");
    await app.press("id:files-compact-tile-1");
    await app.press("id:files-compact-tile-4");
    expect(probeCount(app, "files-compact:open:popup")).toBe(2);
  });

  test("a compact chip with nothing to open takes no press", async () => {
    const app = await openUnit("file-attachment");
    expect(app.accessibility("id:files-compact-tile-3")?.disabled).toBe(true);
    await expect(app.press("id:files-compact-tile-3")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("an issue link opens its address, and its compact tile shows no file kind", async () => {
    const app = await openUnit("file-attachment");
    await app.press("id:files-grid-file-3");
    expect(probeCount(app, "files-grid:open:external")).toBe(1);
    expect(app.texts()).toContain("Fix the sidebar sync");
    expect(app.shows("id:files-compact-tile-2-kind")).toBe(false);
  });

  test("a diagram opens in the context panel and says so", async () => {
    const app = await openUnit("file-attachment");
    expect(app.texts()).toContain(t("chat.fileAttachment.openInDiagram"));
    await app.press("id:files-grid-file-2");
    expect(probeCount(app, "files-grid:context-file:/work/app/flow.drawio")).toBe(1);
  });

  test("a compact tile names its extension and size", async () => {
    const app = await openUnit("file-attachment");
    const kind = app.texts().find((text) => text.startsWith("PDF · "));
    expect(kind).toBeDefined();
  });

  test("the active editor's selection can be pinned", async () => {
    const app = await openUnit("file-attachment");
    expect(app.accessibility("id:editor-selection-pin")).toMatchObject({
      role: "button",
      label: t("chat.fileAttachment.activeEditor.pinSelection"),
    });
    expect(app.texts()).toContain("sidebar.tsx:12-18");
    await app.press("id:editor-selection-pin");
    expect(probeCount(app, "editor-selection:pin:src/sidebar.tsx:12-18")).toBe(1);
    expect(probeCount(app, "editor-selection:add-file")).toBe(0);
  });
});
