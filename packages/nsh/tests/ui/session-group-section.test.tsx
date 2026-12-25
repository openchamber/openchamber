import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionGroupFolder, sessionGroupIssueUrl, sessionGroupProject } from "../../src/ui/session-group-section.states";
import reactDark from "../../units/session-group-section/react.dark.layout.json";
import reactLight from "../../units/session-group-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-group-section";
const open = (branch: string) => openUnit(unit, {}, { state: `${unit}-${branch}` });

describe("SessionGroupSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty group matches React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [`${unit}-empty`, `${unit}-empty-start`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("a successful empty list stays usable during initialization and reports a retryable failure", async () => {
    const initial = await open("initializing");
    expect(initial.texts()).toContain("Start a session");
    expect(initial.texts()).not.toContain("Loading sessions");
    const loading = await open("loading");
    await loading.waitFor(`id:${unit}-loading-loading`);
    expect(loading.count(`id:${unit}-loading-start`)).toBe(0);
    const failed = await open("failed");
    const id = `${unit}-failed`;
    expect(failed.texts()).toContain("Could not initialize workspace.");
    expect(failed.texts()).not.toContain("Could not refresh sessions.");
    expect(failed.accessibility(`id:${id}-retry`)).toMatchObject({ role: "button", name: "Try again", disabled: false });
    await failed.press(`id:${id}-retry`);
    expect(probeCount(failed, `${id}:retry:expanded:project-expanded`)).toBe(1);
  });

  test("opening a new session selects the project and closes the mobile switcher", async () => {
    const app = await open("mobile-empty");
    const id = `${unit}-mobile-empty`;
    await app.press(`id:${id}-start`);
    expect(probeCount(app, `${id}:project:${sessionGroupProject.id}`)).toBe(1);
    expect(probeCount(app, `${id}:switcher:false`)).toBe(1);
    expect(probeCount(app, `${id}:draft:${JSON.stringify({ selectedProjectId: sessionGroupProject.id, directoryOverride: sessionGroupProject.path })}`)).toBe(1);
  });

  test("renaming and deleting a folder uses its owning scope", async () => {
    const app = await open("rename");
    const id = `${unit}-rename`;
    const folder = `id:${id}-folder-${sessionGroupFolder.id}`;
    await app.clear(`${folder}-rename-input`);
    await app.type(`${folder}-rename-input`, "Renamed folder");
    await app.submit(`${folder}-rename-input`);
    // Saving calls both onRename and onRenameSave, in React too, and each renames the folder.
    expect(probeCount(app, `${id}:rename:${sessionGroupProject.path}:${sessionGroupFolder.id}:Renamed folder`)).toBe(2);
    expect(app.texts()).toContain("Renamed folder");
    await app.hover(`${folder}-header`);
    await app.press(`${folder}-delete`);
    expect(probeCount(app, `${id}:delete:${sessionGroupProject.path}:${sessionGroupFolder.id}`)).toBe(1);
    expect(app.count(folder)).toBe(0);
  });

  test("a linked issue uses the owning project rather than the external worktree path", async () => {
    const app = await open("reference");
    const id = `${unit}-reference`;
    const reference = `id:${id}-reference`;
    expect(app.accessibility(reference)).toMatchObject({ name: "#5028", role: "button", disabled: false });
    await app.press(reference);
    expect(probeCount(app, `${id}:board:${sessionGroupProject.path}:${sessionGroupIssueUrl}`)).toBe(1);
  });

  test("show more advances by the batch and show fewer restores the first batch", async () => {
    const app = await open("limited");
    const id = `${unit}-limited`;
    expect(app.count(`id:${id}-session-sample-3`)).toBe(0);
    await app.press(`id:${id}-more`);
    expect(probeCount(app, `${id}:more:${id}:2:2`)).toBe(1);
    expect(app.count(`id:${id}-session-sample-3`)).toBe(1);
    await app.press(`id:${id}-fewer`);
    expect(probeCount(app, `${id}:fewer:${id}`)).toBe(1);
    expect(app.count(`id:${id}-session-sample-3`)).toBe(0);
  });

  test("the group's hint keeps its linked issue reachable and closes 750 ms after the pointer leaves", async () => {
    const app = await openUnit(unit, { width: 900, clock: {} }, { state: `${unit}-reference` });
    const issue = "text:Worktree issue";
    await app.hover(`id:${unit}-reference-toggle`);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(true);
    await app.hover(issue);
    await app.clock?.runFor(1500);
    expect(app.shows(issue)).toBe(true);
    await app.hover(`id:${unit}-reference-body`);
    await app.clock?.runFor(600);
    expect(app.shows(issue)).toBe(true);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(false);
  });
});
