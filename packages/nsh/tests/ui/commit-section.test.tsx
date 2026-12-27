import { expectReactBox } from "../helpers/react-box";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { describe, expect, test } from "nsh/test";

import { commitSectionStates } from "../../src/ui/commit-section.states";
import reactDark from "../../units/commit-section/react.dark.layout.json";
import reactLight from "../../units/commit-section/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const parts = ["title", "summary", "collapse", "generate", "commit", "push", "gitmoji", "actions"];
const ids = commitSectionStates.flatMap(({ id }) => [id, ...parts.map((part) => `${id}-${part}`)]);

describe("CommitSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("commit-section", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // The narrow title squeezes the summary to nothing in React as well, and the test host lists no view without width.
        if (expected.bounds.width === 0) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // The message is within a pixel of the field's width, and the test host has no kerning.
        if (id === "commit-section-push-label-hidden") {
          expectReactHeightAroundLines(app, react.nodes, id, { lines: [18], most: 1 });
          expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("commit-section");
    // React's textContent ends with the message field's text; here the field holds it as its value.
    const messages = new Map(commitSectionStates.map(({ id, props }) => [id, props.commitMessage]));
    const drawn = reactLight.nodes.map((node: { testID: string | null; text?: string | null }) => {
      const message = messages.get(node.testID ?? "");
      if (!message || !node.text) return node;
      expect(node.text.endsWith(message)).toBe(true);
      expect(app.value(`id:${node.testID} >> label:Commit message`)).toBe(message);
      return { ...node, text: node.text.slice(0, -message.length) };
    });
    expectReactTexts(app, drawn);
  });

  test("the actions call their handlers once and name themselves", async () => {
    const app = await openUnit("commit-section");
    const id = "commit-section-ready";
    expect(app.accessibility(`id:${id}-generate`)?.label).toBe("Generate commit message");
    expect(app.accessibility(`id:${id}-commit`)?.label).toBe("Commit");
    expect(app.accessibility(`id:${id}-push`)?.label).toBe("Commit and sync");
    await app.press(`id:${id}-generate`);
    await app.press(`id:${id}-commit`);
    await app.press(`id:${id}-push`);
    expect([
      probeCount(app, `${id}:onGenerateMessage`),
      probeCount(app, `${id}:onCommit`),
      probeCount(app, `${id}:onCommitAndPush`),
    ]).toEqual([1, 1, 1]);
  });

  test("nothing to commit, a running action, a pending index write or a blocked network disables what React disables", async () => {
    const app = await openUnit("commit-section");
    expect(app.enabled("id:commit-section-empty-commit")).toBe(false);
    expect(app.enabled("id:commit-section-empty-generate")).toBe(false);
    expect(app.enabled("id:commit-section-no-message-commit")).toBe(false);
    expect(app.enabled("id:commit-section-no-message-generate")).toBe(true);
    expect(app.enabled("id:commit-section-generating-generate")).toBe(false);
    expect(app.enabled("id:commit-section-committing-push")).toBe(false);
    expect(app.enabled("id:commit-section-pending-index-commit")).toBe(false);
    expect(app.enabled("id:commit-section-network-blocked-push")).toBe(false);
    expect(app.enabled("id:commit-section-network-blocked-commit")).toBe(true);
    await pressDisabled(app, "id:commit-section-empty-commit");
    expect(probeCount(app, "commit-section-empty:onCommit")).toBe(0);
  });

  test("the message field keeps the focus from its first letter to an empty field and back", async () => {
    const app = await openUnit("commit-section", {}, { live: "true" });
    const field = "label:Commit message";
    await app.type(field, "a");
    for (const key of ["b", "backspace", "backspace", "c", "d"]) await app.keyboard.press(key);
    expect(app.value(field)).toBe("cd");
    await app.keyboard.press("Control+Enter");
    expect(probeCount(app, "live:commit:cd")).toBe(1);
  });

  test("the staged count and the busy labels show as React's", async () => {
    const app = await openUnit("commit-section");
    const texts = app.texts();
    for (const text of ["3 staged", "Stage files to enable commit.", "Committing...", "Commit & sync"]) expect(texts).toContain(text);
  });

  test("a collapsible form folds to one line and opens again", async () => {
    const app = await openUnit("commit-section");
    const id = "commit-section-collapsible-open";
    await app.press(`id:${id}-collapse`);
    expect(app.count(`id:${id}-commit`)).toBe(0);
    expect(app.accessibility(`id:${id}`)?.expanded).toBe(false);
    await app.press(`id:${id}`);
    expect(app.count(`id:${id}-commit`)).toBe(1);
    expect(app.count("id:commit-section-collapsed-commit")).toBe(0);
  });

  test("gitmoji opens the picker", async () => {
    const app = await openUnit("commit-section");
    await app.press("id:commit-section-gitmoji-gitmoji");
    expect(probeCount(app, "commit-section-gitmoji:onOpenGitmojiPicker")).toBe(1);
  });

  test("a narrow action row drops the labels, the push label first", async () => {
    const app = await openUnit("commit-section");
    expect(app.texts().filter((text) => text === "Generate").length).toBeGreaterThan(0);
    expect(app.layout("id:commit-section-narrow-generate")?.width).toBeLessThan(app.layout("id:commit-section-ready-generate")?.width ?? 0);
    expect(app.layout("id:commit-section-push-label-hidden-push")?.width).toBeLessThan(app.layout("id:commit-section-ready-push")?.width ?? 0);
  });

  test("the collapsed form is a button that says it is folded and opens on a press", async () => {
    const app = await openUnit("commit-section");
    const node = app.accessibility("id:commit-section-collapsed");
    expect({ role: node?.role, expanded: node?.expanded ?? false }).toEqual({ role: "button", expanded: false });
    await app.press("id:commit-section-collapsed");
    await app.waitFor("id:commit-section-collapsed-commit");
    expect(app.accessibility("id:commit-section-collapsed-collapse")?.label).toBe("Collapse commit form");
  });

  test("the title names the repository when one is given", async () => {
    const app = await openUnit("commit-section");
    expect(app.accessibility("id:commit-section-in-repository-title")?.name).toContain("openchamber");
    expect(app.accessibility("id:commit-section-ready-title")?.name).toBe("Commit");
  });
});
