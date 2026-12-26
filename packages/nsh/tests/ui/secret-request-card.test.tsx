import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { pressOrFocusInput } from "../../scripts/test-build/actions/nsh-driver";
import { secretCardStates, syntheticInput } from "../../src/ui/secret-request-card.states";
import reactDark from "../../units/secret-request-card/react.dark.layout.json";
import reactLight from "../../units/secret-request-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const unit = "secret-request-card";
const openState = (state: string) => {
  const frame = secretCardStates.find(({ id }) => id === `${unit}-${state}`);
  if (!frame) throw new Error(`Unknown secret card fixture ${state}`);
  return openUnit(unit, { width: frame.width + 32 }, { state: frame.id });
};

for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the request card uses the React layout in ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme, width: 592 });
    const id = `${unit}-request`;
    const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
    if (!expected) throw new Error(`React fixture did not draw ${id}`);
    expect(app.count(`id:${id}`)).toBe(1);
    expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected.bounds.height });
    expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    expectReactTexts(app, react.nodes);
  });
}

test("the reveal button toggles without losing the typed value and Enter submits that value", async () => {
  const app = await openState("request");
  const input = `id:${unit}-request-input`;
  const reveal = `id:${unit}-request-reveal`;
  const submit = `id:${unit}-request-submit`;
  expect(app.accessibility(submit)?.disabled).toBe(true);
  expect(app.accessibility(reveal)?.pressed).toBe("false");
  const showLabel = app.accessibility(reveal)?.name;
  await app.type(input, syntheticInput);
  expect(app.accessibility(submit)?.disabled).toBe(false);
  await app.press(reveal);
  expect(app.accessibility(reveal)?.pressed).toBe("true");
  expect(app.accessibility(reveal)?.name).not.toBe(showLabel);
  expect(app.value(input)).toBe(syntheticInput);
  await app.press(reveal);
  expect(app.accessibility(reveal)?.pressed).toBe("false");
  expect(app.accessibility(reveal)?.name).toBe(showLabel);
  await pressOrFocusInput(app, input);
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, `${unit}-request:request:true`) === 1);
  expect(app.count(input)).toBe(0);
});

test("offline prevents sending and a machine-scoped request has no credential input", async () => {
  const offline = await openState("request-offline");
  const state = `${unit}-request-offline`;
  await offline.type(`id:${state}-input`, syntheticInput);
  await offline.keyboard.press("enter");
  for (const control of ["submit", "decline"]) expect(offline.accessibility(`id:${state}-${control}`)?.disabled).toBe(true);
  expect(probeCount(offline, `${state}:request:true`)).toBe(0);
  const remote = await openState("request-remote");
  expect(remote.count(`id:${unit}-request-remote`)).toBe(1);
  expect(remote.count(`id:${unit}-request-remote-input`)).toBe(0);
});

test("sending disables each request control until the host answers", async () => {
  const app = await openState("request-pending");
  const id = `${unit}-request-pending`;
  await app.type(`id:${id}-input`, syntheticInput);
  await app.press(`id:${id}-submit`);
  await app.waitUntil(() => probeCount(app, `${id}:request:true`) === 1);
  for (const control of ["input", "submit", "decline", "reveal"]) expect(app.accessibility(`id:${id}-${control}`)?.disabled).toBe(true);
});

test("a run sends newly entered values and identifies the saved fields separately", async () => {
  const app = await openState("run-all-options");
  const id = `${unit}-run-all-options`;
  await app.waitFor(`id:${id}-BUILD_ACCESS-input`);
  await app.type(`id:${id}-BUILD_ACCESS-input`, syntheticInput);
  await app.press(`id:${id}-submit`);
  await app.waitUntil(() => probeCount(app, `${id}:run:true:BUILD_ACCESS::::REPORT_ACCESS,CACHE_ACCESS`) === 1);
});

test("forgetting a single saved field returns it to the form", async () => {
  const app = await openState("run-saved");
  const id = `${unit}-run-saved`;
  await app.waitFor(`id:${id}-REPORT_ACCESS-forget`);
  expect(app.accessibility(`id:${id}-REPORT_ACCESS-forget`)?.role).toBe("button");
  await app.press(`id:${id}-REPORT_ACCESS-forget`);
  await app.waitFor(`id:${id}-REPORT_ACCESS-input`);
  expect(probeCount(app, `${id}:forget:REPORT_ACCESS`)).toBe(1);
  expect(app.accessibility(`id:${id}-submit`)?.disabled).toBe(true);
});

test("confirming forget names every saved field and passes no replacement values", async () => {
  const app = await openState("forget");
  const id = `${unit}-forget`;
  await app.waitFor(`id:${id}-submit`);
  await app.press(`id:${id}-submit`);
  await app.waitUntil(() => probeCount(app, `${id}:run:true:::::BUILD_ACCESS,REPORT_ACCESS,CACHE_ACCESS`) === 1);
});
