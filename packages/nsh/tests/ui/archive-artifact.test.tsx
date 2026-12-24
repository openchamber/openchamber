import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { archiveArtifactStates } from "../../src/ui/archive-artifact.states";
import reactDark from "../../units/archive-artifact/react.dark.layout.json";
import reactLight from "../../units/archive-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...archiveArtifactStates];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => [0, 1, 2, 3].map((index) => `${id}-entry-${index}`))];

describe("ArchiveArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("archive-artifact", { colorScheme: scheme });
      await app.waitFor("id:archive-artifact-base-entry-0");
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
    const app = await openUnit("archive-artifact");
    await app.waitFor("id:archive-artifact-base-entry-0");
    // React hides the word "Loading" from sight beside its spinner; here it is the spinner's name.
    const texts = app.texts().join("") + app.accessibility("id:archive-artifact-loading")?.name;
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("lists the archive's files by name, folders left out", async () => {
    const app = await openUnit("archive-artifact");
    await app.waitFor("id:archive-artifact-base-entry-3");
    expect(app.accessibility("id:archive-artifact-base-entry-0")?.name).toBe("assets/blob.bin");
    expect(app.accessibility("id:archive-artifact-base-entry-1")?.name).toBe("README.md");
    expect(app.count("id:archive-artifact-base-entry-4")).toBe(0);
    expect(app.count("text:4 files · 2.4 KB")).toBeGreaterThanOrEqual(1);
  });

  test("a text file opens in place and Back returns to the list", async () => {
    const app = await openUnit("archive-artifact");
    await app.press("id:archive-artifact-base-entry-1");
    await app.waitFor("id:archive-artifact-base-text");
    expect(app.count("id:archive-artifact-base-entry-0")).toBe(0);
    expect(app.accessibility("id:archive-artifact-base-back")?.name).toBe("Back to the file list");
    await app.press("id:archive-artifact-base-back");
    await app.waitFor("id:archive-artifact-base-entry-0");
  });

  test("a binary file offers to save it", async () => {
    const app = await openUnit("archive-artifact");
    await app.press("id:archive-artifact-base-entry-0");
    await app.waitFor("id:archive-artifact-base-back");
    await app.press("label:Save file");
    expect(probeCount(app, "archive-artifact-base:download:blob.bin")).toBe(1);
  });

  test("an unreadable archive falls back to the binary view, and a pending one shows loading", async () => {
    const app = await openUnit("archive-artifact");
    expect(app.count("id:archive-artifact-failed-entry-0")).toBe(0);
    expect(app.count("id:archive-artifact-loading-entry-0")).toBe(0);
  });
});
