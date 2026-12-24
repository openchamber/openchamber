import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { aboutReleaseNotesStates } from "../../src/ui/about-release-notes.states";
import reactDark from "../../units/about-release-notes/react.dark.layout.json";
import reactLight from "../../units/about-release-notes/react.light.layout.json";
import { headless, openUnit } from "../helpers/open-unit";

const states = [...aboutReleaseNotesStates];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => [`${id}-all`, `${id}-release-0`, `${id}-release-1`])];

// Headless gives both lines of the wrapped title the date's 18 px. A window draws the first one at 17, React at 16.8.
const headlessExtraHeight = (id: string) => (id === "about-release-notes-narrow" ? 1 : 0);

const comparable = (text: string) => text.replace(/[\s•]/g, "").toLowerCase();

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
        const height = app.layout(`id:${id}`)?.height;
        const extra = headless(app) ? headlessExtraHeight(id) : 0;
        expectReactBox({ id, height: height == null ? height : height - extra, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("about-release-notes");
    await app.waitFor("id:about-release-notes-base-release-0");
    const drawn = comparable(app.texts().join(""));
    const expected = reactLight.nodes.flatMap(({ text }: { text: string | null }) => text ? [comparable(text)] : []);
    expect(expected.some((text: string) => text.includes("settingssearchfindsmachinenames."))).toBe(true);
    for (const text of expected) expect(drawn).toContain(text);
    expect(app.texts()).toContain("IMPROVEMENTS");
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
