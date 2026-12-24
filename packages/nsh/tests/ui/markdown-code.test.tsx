import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownCodeStates } from "../../src/ui/markdown-code.states";
import reactDark from "../../units/markdown-code/react.dark.layout.json";
import reactLight from "../../units/markdown-code/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...markdownCodeStates];

describe("MarkdownCode", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-code", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-code");
    // React joins a block's header and lines and keeps the header's case, which CSS lowers. NSH lists what is shown, with line numbers.
    const flat = (text: string) => text.replace(/\s/g, "").toLowerCase();
    const texts = flat(app.texts().filter((text) => !/^\d+$/.test(text)).join(""));
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(flat(node.text));
  });

  test("the header names the fence's language, text without one, and a proposal or suggestion by its title", async () => {
    const app = await openUnit("markdown-code");
    const texts = app.texts();
    expect(texts).toContain("ts");
    expect(texts).toContain("text");
    expect(texts).toContain("proposal");
    expect(texts).toContain("suggested change");
  });

  test("numbers every line of the source, the empty one too", async () => {
    const app = await openUnit("markdown-code");
    const texts = app.texts();
    for (const number of ["1", "2", "3", "4"]) expect(texts).toContain(number);
    expect(texts).toContain("export function greet(name: string) {");
  });

  test("the wrap toggle is a pressed button while lines wrap, and a press turns wrapping off", async () => {
    const app = await openUnit("markdown-code");
    const before = app.accessibility("id:markdown-code-base-wrap");
    expect(before?.role).toBe("button");
    expect(before?.name).toBe("Disable line wrap");
    expect(before?.pressed).toBe("true");
    await app.press("id:markdown-code-base-wrap");
    const after = app.accessibility("id:markdown-code-base-wrap");
    expect(after?.name).toBe("Enable line wrap");
    expect(after?.pressed).toBe("false");
  });

  test("copy shows Copied for two seconds, then Copy code again", async () => {
    const app = await openUnit("markdown-code");
    expect(app.accessibility("id:markdown-code-base-copy")).toMatchObject({ name: "Copy code", role: "button", disabled: false });
    await app.press("id:markdown-code-base-copy");
    await app.waitUntil(() => app.accessibility("id:markdown-code-base-copy")?.name === "Copied");
    expect(app.clipboard()).toBe(states.find(({ id }) => id === "markdown-code-base")?.source);
    await app.wait(2100);
    expect(app.accessibility("id:markdown-code-base-copy")?.name).toBe("Copy code");
  });

  test("a resolved clipboard failure does not display Copied or schedule a reset", async () => {
    const app = await openUnit("markdown-code");
    const id = "markdown-code-copy-failed";
    const source = states.find((state) => state.id === id)?.source;
    await app.press(`id:${id}-copy`);
    expect(probeCount(app, `${id}:write:${source}`)).toBe(1);
    expect(app.accessibility(`id:${id}-copy`)?.name).toBe("Copy code");
    expect(probeCount(app, `${id}:reset-scheduled`)).toBe(0);
  });

  test("a write completing after the code unmounts cannot schedule feedback", async () => {
    const app = await openUnit("markdown-code");
    const id = "markdown-code-copy-deferred";
    const source = states.find((state) => state.id === id)?.source;
    await expect(app.press(`id:${id}-resolve`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.press(`id:${id}-copy`);
    expect(probeCount(app, `${id}:write:${source}`)).toBe(1);
    expect(app.accessibility(`id:${id}-copy`)?.name).toBe("Copy code");
    await app.press(`id:${id}-unmount`);
    expect(app.count(`id:${id}-copy`)).toBe(0);
    await app.press(`id:${id}-resolve`);
    await app.waitUntil(() => probeCount(app, `${id}:resolved`) === 1);
    expect(probeCount(app, `${id}:reset-scheduled`)).toBe(0);
    await app.press(`id:${id}-unmount`);
    expect(app.accessibility(`id:${id}-copy`)?.name).toBe("Copy code");
  });

  test("a proposal has no wrap toggle, only copy", async () => {
    const app = await openUnit("markdown-code");
    expect(app.count("id:markdown-code-diff-wrap")).toBe(0);
    expect(app.count("id:markdown-code-diff-copy")).toBe(1);
    expect(app.count("id:markdown-code-suggestion-wrap")).toBe(0);
  });

  test("an export draws no actions and hands the source to the export once", async () => {
    const app = await openUnit("markdown-code");
    for (const state of states.filter((entry) => entry.purpose)) {
      expect(app.count(`id:${state.id}-copy`)).toBe(0);
      expect(app.count(`id:${state.id}-wrap`)).toBe(0);
      expect(probeCount(app, `${state.id}:onExportCode:${state.language}:${JSON.stringify(`${state.source}\n`)}`)).toBe(1);
    }
  });

  test("highlighted tokens keep their colors", async () => {
    const app = await openUnit("markdown-code");
    expect(String(app.spanStyle("text:compute").color).toLowerCase().startsWith("#6f42c1")).toBe(true);
    expect(app.texts()).toContain("const pending =");
  });
});
