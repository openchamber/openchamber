import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/mobile-walkthrough-screen/react.dark.layout.json";
import reactLight from "../../units/mobile-walkthrough-screen/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:mobile-walkthrough-${part}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the header and contents match React in ${scheme}`, async () => {
    const app = await openUnit("mobile-walkthrough-screen", { colorScheme: scheme });
    for (const testID of ["mobile-walkthrough", "mobile-walkthrough-header", "mobile-walkthrough-subtitle", "mobile-walkthrough-toc"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === testID);
      expect(expected).toBeDefined();
      expect(app.count(`id:${testID}`)).toBe(1);
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: expected?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("Client state");
    expect(app.texts()).toContain("Server state");
  });
}

test("opening a stop changes Back into return to contents and steps carry their exact direction", async () => {
  const app = await openUnit("mobile-walkthrough-screen");
  expect(app.accessibility(id("back"))).toMatchObject({ role: "button", name: "Back", disabled: false });
  await app.press(id("toc-stop-client"));
  await app.waitFor(id("stream"));
  expect(probeCount(app, "stop:client")).toBe(1);
  expect(app.accessibility(id("next"))).toMatchObject({ role: "button", name: "Next step", disabled: false });
  expect(app.accessibility(id("previous"))).toMatchObject({ role: "button", name: "Previous step", disabled: false });
  await app.press(id("next"));
  expect(probeCount(app, "step:1")).toBe(1);
  expect(probeCount(app, "stop:server")).toBe(1);
  await app.press(id("previous"));
  expect(probeCount(app, "step:-1")).toBe(1);
  await app.press(id("back"));
  await app.waitFor(id("toc"));
  expect(probeCount(app, "back")).toBe(0);
  await app.press(id("back"));
  await app.waitFor(id("result"));
  expect(probeCount(app, "back")).toBe(1);
});

test("a fresh generation returns an old reader to the new contents", async () => {
  const app = await openUnit("mobile-walkthrough-screen");
  await app.press(id("toc-stop-server"));
  await app.waitFor(id("stream"));
  await app.press(id("state-regenerated"));
  await app.waitFor(id("toc"));
  expect(app.count(id("stream"))).toBe(0);
  expect(app.count(id("more"))).toBe(1);
});

test("the options sheet dismisses on Escape and on applying a collapse action", async () => {
  const app = await openUnit("mobile-walkthrough-screen");
  expect(app.accessibility(id("more"))).toMatchObject({ role: "button", name: "More walkthrough options", disabled: false });
  await app.press(id("more"));
  await app.waitFor(id("options"));
  expect(app.accessibility("role:dialog[Walkthrough options]")?.name).toBe("Walkthrough options");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(id("options")) === 0);
  await app.press(id("more"));
  await app.press(id("options-collapse"));
  expect(probeCount(app, "collapsed")).toBe(1);
  await app.waitUntil(() => app.count(id("options")) === 0);
  await app.press(id("more"));
  expect(app.accessibility(id("options-collapse"))?.name).toBe("Expand all steps");
});

test("blocked and generation states keep More, while empty and loading do not", async () => {
  const app = await openUnit("mobile-walkthrough-screen");
  for (const state of ["empty", "loading"]) {
    await app.press(id(`state-${state}`));
    expect(app.count(id("empty"))).toBe(1);
    expect(app.count(id("more"))).toBe(0);
    expect(app.count(id("filter"))).toBe(0);
  }
  await app.press(id("state-blocked"));
  expect(app.texts()).toContain("This server has no walkthrough support");
  expect(app.count(id("more"))).toBe(1);
  await app.press(id("blocked-retry"));
  expect(probeCount(app, "retry")).toBe(1);
  await app.press(id("state-stages"));
  expect(app.count(id("stages"))).toBe(1);
  expect(app.texts()).toContain("Collecting the changes");
  expect(app.count(id("more"))).toBe(1);
});

test("the narrow RTL contents can toggle the unreviewed filter and retain step navigation", async () => {
  const app = await openUnit("mobile-walkthrough-screen");
  await app.press(id("state-rtl"));
  expect(app.layout(id("frame-rtl"))?.width).toBe(320);
  expect(app.accessibility("role:button[Unreviewed files only]")?.pressed).toBe("false");
  await app.press(id("filter"));
  expect(app.accessibility("role:button[Unreviewed files only]")?.pressed).toBe("true");
  await app.press(id("toc-stop-client"));
  expect(app.count(id("step"))).toBe(1);
});
