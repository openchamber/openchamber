import { describe, expect, test } from "nsh/test";

import { draftProjectNameStates } from "../../src/ui/draft-project-name.states";
import reactDark from "../../units/draft-project-name/react.dark.layout.json";
import reactLight from "../../units/draft-project-name/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const picker = "draft-project-name-picker";

describe("DraftProjectName", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-project-name", { colorScheme: scheme });
      expect(react.nodes.some((node: ReferenceNode) => node.testID === `${picker}-name`)).toBe(true);
      expectHeightsAndFills(app, react);
      for (const { id } of draftProjectNameStates) expect(app.count(`id:${id}`)).toBe(1);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("draft-project-name");
    const texts = app.texts();
    const labels = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(texts).toContain(label);
  });

  test("no project name is a button, and a press or a key reaches nothing", async () => {
    const app = await openUnit("draft-project-name");
    for (const { id } of draftProjectNameStates) {
      expect(app.accessibility(`id:${id}-name`)?.role).not.toBe("button");
      expect(app.accessibility(`id:${id}-name`)?.expanded).toBeUndefined();
    }
    expect(app.texts()).toContain("What will this lead take on in ");
    expect(app.texts()).toContain("acme?");
    expect(app.texts()).toContain("Cafe\u0301,");
    // NSH draws the space before the trailing words as a margin.
    expect(app.texts()).toContain("welcome back");
    const greeted = app.layout("id:draft-project-name-punctuation-and-words-name");
    const words = app.layout("text:welcome back");
    const gap = words && greeted ? words.x - greeted.x - greeted.width : 0;
    // The space is 7.5 px wide; views sit on whole pixels.
    expect(Math.abs(gap - 7.5)).toBeLessThan(1);
    expect(app.count(`id:${picker}-name`)).toBe(1);
    await expect(app.press(`id:${picker}-name`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await app.keyboard.press("tab");
    expect(probeCount(app, `${picker}:focus`)).toBe(0);
  });
});
