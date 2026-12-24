import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sourceBoardMetaEditorsStates } from "../../src/ui/source-board-meta-editors.states";
import reactDark from "../../units/source-board-meta-editors/react.dark.layout.json";
import reactLight from "../../units/source-board-meta-editors/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sourceBoardMetaEditorsStates];
const id = (state: string) => `id:source-board-meta-editors-${state}`;

describe("SourceBoardMetaEditors", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-board-meta-editors", { colorScheme: scheme });
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) continue;
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("source-board-meta-editors");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("labels read None without any, and every labels row offers its picker", async () => {
    const app = await openUnit("source-board-meta-editors");
    expect(app.accessibility(`${id("labels-none")}-none`)?.name).toBe("None");
    expect(app.texts().filter((text) => text === "None")).toHaveLength(1);
    expect(app.shows(`${id("labels")}-chips`)).toBe(true);
    expect(app.count("label:Edit labels")).toBe(5);
  });

  test("the reviewer picker waits for the detail, and offers nothing on a closed change request or a failed read", async () => {
    const app = await openUnit("source-board-meta-editors");
    expect(app.shows(`${id("reviewers-loading")}-loading`)).toBe(true);
    expect(app.count(id("reviewers-merged"))).toBe(0);
    expect(app.count(id("reviewers-error"))).toBe(0);
    expect(app.count("label:Edit reviewers")).toBe(1);
  });

  test("the base picker is busy while its own write runs and disabled while another write holds the change request", async () => {
    const app = await openUnit("source-board-meta-editors");
    expect(app.count("label:Edit base branch")).toBe(3);
    expect(app.accessibility(id("base"))?.disabled).toBe(false);
    expect(app.accessibility(id("base-busy"))?.disabled).toBe(true);
    expect(app.accessibility(id("base-blocked"))?.disabled).toBe(true);
  });

  test("assignees show the people the detail names, Unassigned for none, and a pencil only where the account may write", async () => {
    const app = await openUnit("source-board-meta-editors");
    await app.waitFor(`${id("assignees")}-picker`);
    expect(app.shows(`${id("assignees")}-person-ada`)).toBe(true);
    expect(app.shows(`${id("assignees")}-person-grace`)).toBe(true);
    expect(app.accessibility(`${id("assignees-empty")}-empty`)?.name).toBe("Unassigned");
    expect(app.shows(`${id("assignees-loading")}-loading`)).toBe(true);
    expect(app.count(id("assignees-unknown"))).toBe(0);
    expect(app.shows(`${id("assignees-readonly")}-person-ada`)).toBe(true);
    expect(app.count(`${id("assignees-readonly")}-picker`)).toBe(0);
    expect(app.count("label:Edit assignees")).toBe(4);
  });

  test("assignees send the whole set once the picker closes, then refresh", async () => {
    const app = await openUnit("source-board-meta-editors");
    const state = "source-board-meta-editors-assignees";
    await app.press(`id:${state}-picker`);
    await app.press("text:linus");
    await app.press(`id:${state}-picker`);
    expect(probeCount(app, `${state}:issueSetAssignees`)).toBe(1);
    expect(probeCount(app, `${state}:changed`)).toBe(1);
  });

  test("restoring write access rechecks assignee capability before showing its pencil", async () => {
    const app = await openUnit("source-board-meta-editors");
    const assignees = id("assignees");
    const pencil = `${assignees}-picker`;
    await app.waitFor(pencil);
    await app.press(`${assignees}-revoke`);
    expect(app.count(pencil)).toBe(0);

    await app.press(`${assignees}-restore`);
    await app.waitFor(`${assignees}-refuse`);
    expect(app.count(pencil)).toBe(0);
    await app.press(`${assignees}-refuse`);
    expect(app.count(pencil)).toBe(0);
  });

  test("labels write through the call that matches the reference and report what was written", async () => {
    const app = await openUnit("source-board-meta-editors");
    const state = "source-board-meta-editors-labels-pull";
    await app.press(`id:${state}-picker`);
    await app.press("text:bug");
    await app.press(`id:${state}-picker`);
    expect(probeCount(app, `${state}:changeRequestSetLabels`)).toBe(1);
    expect(probeCount(app, `${state}:issueSetLabels`)).toBe(0);
    expect(probeCount(app, `${state}:written`)).toBe(1);
    expect(probeCount(app, `${state}:changed`)).toBe(1);
  });

  test("the assignee and reviewer pickers show their hints while the detail is read again", async () => {
    const app = await openUnit("source-board-meta-editors", {}, { rereads: "true" });
    await app.waitFor(`${id("assignees")}-picker`);
    await app.hover(`${id("assignees")}-picker`);
    await app.waitFor(`${id("assignees")}-picker-tooltip`, { timeout: 2000 });
    await app.hover(id("reviewers"));
    await app.waitFor(`${id("reviewers")}-tooltip`, { timeout: 2000 });
  });
});
