import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileTreeErrorRowStates } from "../../src/ui/file-tree-error-row.states";
import interactions from "../../units/file-tree-error-row/interactions.json";
import reactDark from "../../units/file-tree-error-row/react.dark.layout.json";
import reactLight from "../../units/file-tree-error-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "file-tree-error-row";
const base = `${unit}-base`;
const retry = `id:${base}-retry`;
const tooltip = `id:${base}-tooltip`;
const refreshLabel = "تحديث";
const retryHint = "إعادة تحميل هذا المجلد";
const baseRefresh = `${base}:onRefresh:/workspace/src`;
const references = [["light", reactLight], ["dark", reactDark]] as const;

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

async function openFixture(options: { platform?: "linux" | "ios" | "macos"; colorScheme?: "dark" | "light" } = {}) {
  const app = await openUnit(unit, { platform: "linux", clock: {}, ...options });
  await app.waitFor(retry);
  return app;
}

type ReferenceWithText = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };

function expectLayout(app: App, reference: ReferenceWithText) {
  for (const { id } of fileTreeErrorRowStates) {
    for (const part of [id, `${id}-frame`, `${id}-retry`]) {
      expect(reference.nodes.some((node) => node.testID === part)).toBe(true);
      expect(app.count(`id:${part}`)).toBe(1);
    }
  }
  expectReferenceBoxes(app, reference);
  const texts = app.texts();
  expect(texts).toContain(refreshLabel);
  expect(texts).toContain("تعذّر تحميل هذا المجلد.");
  for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
}

describe("FileTreeErrorRow", () => {
  for (const [scheme, reference] of references) {
    test(`matches the reference heights, fills and text in ${scheme}`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      expectLayout(app, reference);
    });

    test(`shows the retry hint on hover and closes it on press in ${scheme}`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      expect(app.shows(tooltip)).toBe(false);
      await app.hover(retry);
      await app.wait(299);
      expect(app.shows(tooltip)).toBe(false);
      await play(app, "hover");
      await app.wait(300);
      expect(app.texts()).toContain(retryHint);
      expectReactBox({ id: retry, hover: app.viewStyle(retry)?.backgroundColor ?? null }, {
        id: retry, hover: referenceState(reference, `${base}-retry`, "hover"),
      });
      expect(app.layout(retry)?.y).toBe((app.layout(tooltip)?.y ?? 0) + (app.layout(tooltip)?.height ?? 0) + 6);
      expect(probeCount(app, baseRefresh)).toBe(0);

      await play(app, "press");
      await app.waitUntil(() => !app.shows(tooltip));
      expect(probeCount(app, baseRefresh)).toBe(1);
    });
  }

  test("each retry button has a localized name and sends only its own directory", async () => {
    const app = await openFixture();
    for (const { id, directory } of fileTreeErrorRowStates) {
      const control = `id:${id}-retry`;
      expect(app.accessibility(control)?.role).toBe("button");
      expect(app.accessibility(control)?.name).toBe(refreshLabel);
      expect(app.accessibility(control)?.disabled).toBe(false);
      expect(app.shows(`id:${id}-tooltip`)).toBe(false);
      await app.press(control);
      expect(probeCount(app, `${id}:onRefresh:${directory}`)).toBe(1);
    }
  });

  test("Tab opens the hint with keyboard-visible focus, then moves to the next retry button", async () => {
    const app = await openFixture();
    await play(app, "keyboard-focus");
    expect(app.texts()).toContain(retryHint);
    expectReactBox({ id: retry, hover: app.viewStyle(retry)?.backgroundColor ?? null }, {
      id: retry, hover: referenceState(reactLight, `${base}-retry`, "hover"),
    });
    expect(probeCount(app, baseRefresh)).toBe(0);

    const next = await openFixture();
    await play(next, "keyboard-blur");
    await next.waitUntil(() => !next.shows(tooltip));
    expect(probeCount(next, `${unit}-root:onRefresh:/workspace`)).toBe(0);
  });

  test("Escape closes the hint, leaves focus on retry and does not refresh", async () => {
    const app = await openFixture();
    await play(app, "escape");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(probeCount(app, baseRefresh)).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, baseRefresh)).toBe(1);
  });

  for (const key of ["enter", "space"]) {
    test(`${key} retries the focused folder once`, async () => {
      const app = await openFixture();
      await play(app, key);
      await app.waitUntil(() => !app.shows(tooltip));
      expect(probeCount(app, baseRefresh)).toBe(1);
    });
  }

  test("holding the button on touch shows the hint without retrying; a later tap retries", async () => {
    const app = await openFixture({ platform: "ios" });
    await app.longPress(retry);
    await app.waitFor(tooltip);
    expect(app.texts()).toContain(retryHint);
    expect(probeCount(app, baseRefresh)).toBe(0);
    await app.waitUntil(() => !app.shows(tooltip));
    await app.press(retry);
    expect(probeCount(app, baseRefresh)).toBe(1);
  });
});
