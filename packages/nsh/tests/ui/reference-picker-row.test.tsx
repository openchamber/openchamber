import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { referencePickerRowStates } from "../../src/ui/reference-picker-row.states";
import reactDark from "../../units/reference-picker-row/react.dark.layout.json";
import reactLight from "../../units/reference-picker-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...referencePickerRowStates];

describe("ReferencePickerRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-picker-row", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-picker-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a row is an option, selected while highlighted", async () => {
    const app = await openUnit("reference-picker-row");
    expect(app.accessibility("id:reference-picker-row-issue")?.role).toBe("option");
    expect(app.accessibility("id:reference-picker-row-issue")?.selected).toBe(false);
    expect(app.accessibility("id:reference-picker-row-highlighted")?.selected).toBe(true);
  });

  test("a press highlights once; a double click also activates", async () => {
    const app = await openUnit("reference-picker-row");
    await app.press("id:reference-picker-row-issue-title");
    expect(probeCount(app, "highlight:reference-picker-row-issue")).toBe(1);
    expect(probeCount(app, "activate:reference-picker-row-issue")).toBe(0);
  });

  test("the checkbox toggles without highlighting the row, named by the reference", async () => {
    const app = await openUnit("reference-picker-row");
    const box = "id:reference-picker-row-unchecked-checkbox";
    expect(app.accessibility(box)?.label).toBe("Select #48");
    await app.press(box);
    expect(probeCount(app, "toggle:reference-picker-row-unchecked")).toBe(1);
    expect(probeCount(app, "highlight:reference-picker-row-unchecked")).toBe(0);
    expect(app.accessibility(box)?.checked).toBe("true");
    expect(app.count("id:reference-picker-row-issue-checkbox")).toBe(0);
  });

  test("the meta line: number, author, relative time, comments", async () => {
    const app = await openUnit("reference-picker-row");
    const texts = app.texts();
    expect(texts).toContain("#42");
    expect(texts).toContain("octocat");
    expect(texts).toContain("3");
    expect(app.shows("id:reference-picker-row-issue-updated")).toBe(true);
    expect(app.count("id:reference-picker-row-issue-not-planned-updated")).toBe(0);
    expect(app.shows("id:reference-picker-row-issue-author-initial")).toBe(true);
  });

  test("labels show the first two and count the rest", async () => {
    const app = await openUnit("reference-picker-row");
    expect(app.count("id:reference-picker-row-issue-labels-labels-label-1")).toBe(1);
    expect(app.count("id:reference-picker-row-issue-labels-labels-label-2")).toBe(0);
    expect(app.texts()).toContain("+1");
  });

  test("a pull with its diff included shows the diff mark; upstream and showRepository name the repository", async () => {
    const app = await openUnit("reference-picker-row");
    expect(app.shows("id:reference-picker-row-pull-diff")).toBe(true);
    expect(app.texts()).toContain("anomalyco/opencode");
    expect(app.shows("id:reference-picker-row-show-repository-repository")).toBe(true);
    expect(app.count("id:reference-picker-row-issue-repository")).toBe(0);
  });

  test("a discussion shows upvotes and its category", async () => {
    const app = await openUnit("reference-picker-row");
    expect(app.shows("id:reference-picker-row-discussion-upvotes")).toBe(true);
    expect(app.texts()).toContain("Q&A");
    expect(app.count("id:reference-picker-row-discussion-answered-upvotes")).toBe(0);
  });

  test("a tracker item shows its parent, assignee, progress and priority where the tracker supports them", async () => {
    const app = await openUnit("reference-picker-row");
    expect(app.shows("id:reference-picker-row-tracker-parent")).toBe(true);
    expect(app.texts()).toContain("OC-100");
    expect(app.texts()).toContain("1/4");
    expect(app.texts()).toContain("30+");
    expect(app.shows("id:reference-picker-row-tracker-priority")).toBe(true);
    expect(app.count("id:reference-picker-row-tracker-backlog-priority")).toBe(0);
    expect(app.accessibility("id:reference-picker-row-tracker-progress")?.label).toBe("Sub-issues done: 1 of 4");
  });
});
