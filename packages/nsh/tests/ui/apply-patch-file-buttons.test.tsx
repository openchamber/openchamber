import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { APPLY_PATCH_OPEN_DIFF_LABEL_KEY, applyPatchFileButtonsStates } from "../../src/ui/apply-patch-file-buttons.states";
import reactDark from "../../units/apply-patch-file-buttons/react.dark.layout.json";
import reactLight from "../../units/apply-patch-file-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = applyPatchFileButtonsStates.flatMap((state) => [
  `${state.id}-frame`,
  ...state.entries.map((_entry, index) => `${state.id}-file-${index}`),
]);

describe("ApplyPatchFileButtons", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("apply-patch-file-buttons", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("one labelled button per file that still exists, paths relative to the project", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    const label = t(APPLY_PATCH_OPEN_DIFF_LABEL_KEY);
    for (const [index, path] of ["src/first.ts", "src/second.ts"].entries()) {
      const node = app.accessibility(`id:patch-files-file-${index}`);
      expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: `${label}: ${path}` });
    }
    expect(app.accessibility("id:patch-files-file-2")?.role ?? null).toBeNull();
    expect(app.texts()).toContain("gone.ts");
  });

  test("a press opens that file once, with its own record (its index in the metadata); without a handler nothing is a button", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    await app.press("id:patch-files-file-1");
    expect(probeCount(app, "patch-files-open:1")).toBe(1);
    await app.press("id:patch-files-file-0");
    expect(probeCount(app, "patch-files-open:0")).toBe(1);
    expect(probeCount(app, "patch-files-open:1")).toBe(1);
    expect(app.accessibility("id:patch-files-static-file-0")?.role ?? null).toBeNull();
    expect(app.accessibility("id:patch-files-static-file-1")?.role ?? null).toBeNull();
  });

  test("a deleted file is named but cannot be pressed", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    expect(app.accessibility("id:patch-files-file-2")?.role ?? null).toBeNull();
    expect(app.accessibility("id:patch-files-legacy-file-2")?.role ?? null).toBeNull();
    expect(app.texts().some((text) => text.includes("old-api.ts"))).toBe(true);
    expect(probeCount(app, "patch-files-open:2")).toBe(0);
  });

  test("legacy paths and move destinations stay openable", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    const label = t(APPLY_PATCH_OPEN_DIFF_LABEL_KEY);
    expect(app.accessibility("id:patch-files-legacy-file-0")).toMatchObject({ role: "button", label: `${label}: new.ts` });
    expect(app.accessibility("id:patch-files-legacy-file-1")).toMatchObject({ role: "button", label: `${label}: legacy.ts` });
    await app.press("id:patch-files-legacy-file-0");
    expect(probeCount(app, "patch-files-legacy-open:0")).toBe(1);
  });

  test("files reported twice are one entry with their counts added", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    expect(app.count("id:patch-files-merged-file-2")).toBe(0);
    expect(app.texts().some((text) => text.includes("+3") && text.includes("−1"))).toBe(true);
    await app.press("id:patch-files-merged-file-0");
    expect(probeCount(app, "patch-files-merged-open:0")).toBe(1);
  });

  test("Return on the focused file opens it", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "patch-files-open:0")).toBe(1);
  });

  test("a single file draws no buttons", async () => {
    const app = await openUnit("apply-patch-file-buttons");
    expect(app.count("id:patch-files-single-file-0")).toBe(0);
  });
});
