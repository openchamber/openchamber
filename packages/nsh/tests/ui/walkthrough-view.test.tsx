import { expect, test } from "nsh/test";

import { WALKTHROUGH_API, WALKTHROUGH_ROOT, WALKTHROUGH_VIEW_ID, WALKTHROUGH_WEB } from "../../src/ui/walkthrough-view.states";
import reactDark from "../../units/walkthrough-view/react.dark.layout.json";
import reactLight from "../../units/walkthrough-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const ID = WALKTHROUGH_VIEW_ID;
const part = (name: string) => `id:${ID}-${name}`;
const openState = (state: string) => openUnit(ID, {}, { state });

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the review panel matches React in ${scheme}`, async () => {
    const app = await openUnit(ID, { colorScheme: scheme });
    const ids = [ID, `${ID}-frame`, `${ID}-header`];
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    await app.waitFor(part("header"));
    expectHeightsAndFills(app, reference, ids);
  });
}

test("a provider without pull request diffs shows that reason and never loads or generates a walkthrough", async () => {
  const app = await openState("pr-unavailable");
  expect(app.texts().join(" ")).toContain("GitHub doesn't serve pull request diffs");
  expect(app.texts()).not.toContain("No walkthrough yet");
  expect(app.count("label:Generate walkthrough")).toBe(0);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:pr`)).toBe(0);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:working-tree`)).toBe(0);
  expect(probeCount(app, `generate:${WALKTHROUGH_ROOT}`)).toBe(0);
});

test("the walkthrough reads the repository selected by Changes and follows a later repository switch", async () => {
  const app = await openState("repositories");
  expect(app.texts()).toContain("api");
  expect(probeCount(app, `read:${WALKTHROUGH_API}:working-tree`)).toBe(1);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:working-tree`)).toBe(0);
  expect(probeCount(app, `read:${WALKTHROUGH_WEB}:working-tree`)).toBe(0);
  await app.press(part("select-web"));
  expect(app.texts()).toContain("web");
  expect(probeCount(app, `read:${WALKTHROUGH_WEB}:working-tree`)).toBe(1);
  expect(probeCount(app, `read:${WALKTHROUGH_API}:working-tree`)).toBe(1);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:working-tree`)).toBe(0);
});

test("source menu opens and closes with the keyboard and selecting a different scope rereads that source", async () => {
  const app = await openState("empty");
  expect(app.accessibility(part("source"))?.label).toBe("Select what to review");
  await app.press(part("source"));
  expect(app.accessibility(part("scope-staged"))?.role).toBe("menuitemradio");
  await app.keyboard.press("escape");
  await app.waitFor(part("scope-staged"), { state: "gone" });
  await app.press(part("source"));
  await app.waitFor(part("scope-staged"));
  await app.press(part("scope-staged"));
  await app.waitFor(part("scope-staged"), { state: "gone" });
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:working-tree`)).toBe(2);
});

test("the commit list stays open while opening it rereads the commits", async () => {
  const app = await openState("empty");
  await app.press(part("source"));
  await app.press(part("scope-commit"));
  await app.press("label:Select commit");
  expect(app.count("label:Search commits... >> nth=0")).toBe(1);
  await app.wait(300);
  expect(app.count("label:Search commits... >> nth=0")).toBe(1);
});

test("the commit list closes when the branch changes under it, as in React", async () => {
  const app = await openUnit(ID, {}, { state: "empty", switchesBranch: "true" });
  await app.press(part("source"));
  await app.press(part("scope-commit"));
  await app.press("label:Select commit");
  expect(app.count("label:Search commits... >> nth=0")).toBe(1);
  await app.waitFor("label:Search commits... >> nth=0", { state: "gone" });
  expect(app.accessibility("label:Select commit")?.expanded).toBe(false);
});

test("the rendered review retains navigation and gives narrow screens the summary in the stream", async () => {
  const wide = await openState("wide");
  expect(wide.accessibility(part("resize"))?.label).toBe("Resize the contents column");
  expect(wide.accessibility(part("resize"))?.role).toBe("adjustable");
  expect(wide.count(part("previous"))).toBe(1);
  expect(wide.count(part("next"))).toBe(1);
  const narrow = await openState("narrow");
  expect(narrow.count(part("resize"))).toBe(0);
  expect(narrow.texts().join(" ")).toContain("Read how the status page handles archived folders.");
  await narrow.press(part("more"));
  expect(narrow.accessibility("label:Walkthrough options")?.role).toBe("dialog");
  await narrow.keyboard.press("escape");
  expect(narrow.count("label:Walkthrough options")).toBe(0);
});

test("a repository discovery state never starts walkthrough reads", async () => {
  const app = await openState("outside-repository");
  expect(app.texts().join(" ")).toContain("This directory is not a Git repository");
  expect(app.count(part("header"))).toBe(0);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:working-tree`)).toBe(0);
});
