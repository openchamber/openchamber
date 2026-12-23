import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/subagent-tool-part-content/react.dark.layout.json";
import reactLight from "../../units/subagent-tool-part-content/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = "subagent-tool-part-content";
const open = (state: string) => openUnit(`${id}-${state}`);
const openSubtask = "role:button[Open Explore subtask]";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the completed subagent row matches the React layout in ${scheme}`, async () => {
    const app = await openUnit(id, { colorScheme: scheme });
    for (const part of ["completed", "completed-header"]) {
      const react = reference.nodes.find((node: { testID: string | null }) => node.testID === part);
      const native = app.layout(`id:${part}`);
      if (!react || !native) throw new Error(`Missing ${part} in one of the fixtures`);
      expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
      expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, { id: part, fill: react.background });
    }
  });
}

test("a finished call shows its duration and child link; only expanding shows its result", async () => {
  const app = await openUnit(id);
  expect(app.texts()).toContain("Look around");
  expect(app.texts()).toContain("1m 2s");
  expect(app.accessibility(openSubtask)).toMatchObject({ role: "button", name: "Open Explore subtask", disabled: false });
  expect(app.texts().join(" ")).not.toContain("child-work.ts");
  expect(app.texts().join(" ")).not.toContain("Found two files");
  await app.press("id:completed-header");
  expect(probeCount(app, "toggle:subagent-call")).toBe(1);
  expect(app.texts().join(" ")).toContain("Found two files");
  expect(app.texts().join(" ")).not.toContain("child-work.ts");
});

test("an expanded subagent reply renders UI blocks with inactive buttons", async () => {
  const app = await open("openui");
  expect(app.texts()).toContain("Next step");
  expect(app.accessibility("role:button[Fix]")).toMatchObject({ role: "button", name: "Fix", disabled: true });
  expect(app.texts().join(" ")).not.toContain("root = Stack");
});

test("only the resolved child opens, including a resumed child older than its call", async () => {
  const unlinked = await open("running-unlinked");
  expect(unlinked.shows(openSubtask)).toBe(false);
  expect(unlinked.shows("id:running-unlinked-stop")).toBe(false);
  for (const state of ["running-inferred", "running-resumed"]) {
    const app = await open(state);
    expect(app.accessibility(openSubtask)?.name).toBe("Open Explore subtask");
    expect(app.texts().join(" ")).not.toContain("child-work.ts");
    await app.press(`id:${state}-stop`);
    expect(probeCount(app, "stop:ses_parent:/workspace:ses_child:Look around")).toBe(1);
  }
});

test("stopping targets the linked child once without toggling the tool row", async () => {
  const app = await open("running-linked");
  const stop = "id:running-linked-stop";
  expect(app.accessibility(stop)).toMatchObject({ role: "button", name: "Stop subagent", disabled: false });
  await app.press(stop);
  expect(probeCount(app, "stop:ses_parent:/workspace:ses_child:Look around")).toBe(1);
  expect(probeCount(app, "toggle:subagent-call")).toBe(0);
  expect(app.shows(stop)).toBe(false);
});

test("a failed stop is retryable", async () => {
  const app = await open("stop-failure");
  const stop = "id:stop-failure-stop";
  await app.press(stop);
  await app.waitFor(stop);
  await app.press(stop);
  expect(probeCount(app, "stop:ses_parent:/workspace:ses_child:Look around")).toBe(2);
});

test("user cancellation reads as stopped; a completed report clears background state", async () => {
  for (const state of ["stopped", "background-cancelled"]) {
    const app = await open(state);
    expect(app.texts()).toContain("stopped");
    expect(app.shows(`id:${state}-stop`)).toBe(false);
  }
  const running = await open("background-running");
  expect(running.texts()).toContain("in background");
  expect(running.shows("id:background-running-stop")).toBe(true);
  const done = await open("background-completed");
  expect(done.texts().join(" ")).toContain("Done.");
  expect(done.texts()).not.toContain("in background");
  expect(done.shows("id:background-completed-stop")).toBe(false);
});
