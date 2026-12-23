import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { aboutReleaseNotesStates } from "../../src/ui/about-release-notes.states";
import reactDark from "../../units/about-release-notes/react.dark.layout.json";
import reactLight from "../../units/about-release-notes/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...aboutReleaseNotesStates];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => [`${id}-all`, `${id}-release-0`, `${id}-release-1`])];

describe("AboutReleaseNotes", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("about-release-notes", { colorScheme: scheme });
      await app.waitFor("id:about-release-notes-base-release-0");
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
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-base-release-0");
    // Live React keeps the date on the version's line with nowrap; here non-breaking spaces do, and they read as the same text.
    const texts = app.texts().map((text) => text.replaceAll("\u00a0", " "));
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without release notes nothing is drawn", async () => {
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-base-release-0");
    expect(app.count("id:about-release-notes-none")).toBe(0);
  });

  test("a range of releases labels each card with its version, canaries with their night", async () => {
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-since-release-1");
    expect(app.count("id:about-release-notes-since-release-0 >> text:v2.9.0")).toBe(1);
    expect(app.count("id:about-release-notes-base-release-0 >> text:v2.9.0")).toBe(0);
    expect(app.count("id:about-release-notes-canary-release-1")).toBe(1);
  });

  test("All releases is a link named by its text", async () => {
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-base-all");
    const link = app.accessibility("id:about-release-notes-base-all");
    expect(link?.role).toBe("link");
    expect(link?.name).toBe("All releases");
  });

  test("a range of releases shows each release date on its card", async () => {
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-since-release-1");
    expect(app.count("id:about-release-notes-since-release-1 >> text:Nov 14, 2026")).toBe(1);
  });
});
