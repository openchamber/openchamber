import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { assistantMessageBodyStates, assistantMessageText } from "../../src/ui/assistant-message-body.states";
import reactDark from "../../units/assistant-message-body/react.dark.layout.json";
import reactLight from "../../units/assistant-message-body/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "assistant-message-body";
const openState = (state: string) => {
  const frame = assistantMessageBodyStates.find(({ id }) => id === `${unit}-${state}`);
  if (!frame) throw new Error(`Unknown assistant message fixture ${state}`);
  return openUnit(unit, { width: frame.width + 32 }, { state: frame.id });
};

for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`draws the React message layout in ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme, width: 612 });
    const id = `${unit}-text`;
    const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
    if (!expected) throw new Error(`Missing React layout for ${id}`);
    expect(app.count(`id:${id}`)).toBe(1);
    expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected.bounds.height });
    expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    expect(app.texts()).toContain(assistantMessageText);
    for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });
}

test("only the final slice renders error details, the attachment and footer", async () => {
  const first = await openState("slice-start");
  const last = await openState("slice-end");
  const body = last.layout(`id:${unit}-slice-end`);
  const text = last.layout(`id:${unit}-slice-end >> text:${assistantMessageText.slice(10)}`);
  expect(Math.round((text?.y ?? Number.NaN) - (body?.y ?? Number.NaN))).toBe(10);
  expect(first.count(`id:${unit}-slice-start-footer`)).toBe(0);
  expect(first.count(`id:${unit}-slice-start-details-trigger`)).toBe(0);
  expect(first.texts()).not.toContain("report.txt");
  expect(last.count(`id:${unit}-slice-end-footer`)).toBe(1);
  expect(last.count(`id:${unit}-slice-end-details-trigger`)).toBe(1);
  expect(last.texts()).toContain("report.txt");
});

test("the response-details button exposes the response and returns to the collapsed state", async () => {
  const app = await openState("error-details");
  const trigger = `id:${unit}-error-details-details-trigger`;
  const body = `id:${unit}-error-details-details-body`;
  expect(app.accessibility(trigger)?.name).toBe("Show response details");
  expect(app.accessibility(trigger)?.expanded).toBe(false);
  await app.press(trigger);
  expect(app.accessibility(trigger)?.expanded).toBe(true);
  expect(app.count(body)).toBe(1);
  expect(app.texts().join("\n")).toContain("Fixture response");
  await app.press(trigger);
  expect(app.count(body)).toBe(0);
});

test("a long error can expand and collapse without changing the surrounding message", async () => {
  const app = await openState("long-error");
  const trigger = `id:${unit}-long-error-long-error-toggle`;
  expect(app.accessibility(trigger)?.name).toBe("Show full error");
  await app.press(trigger);
  expect(app.accessibility(trigger)?.expanded).toBe(true);
  expect(app.accessibility(trigger)?.name).toBe("Show less");
  expect(app.texts()).toContain(assistantMessageText);
  await app.press(trigger);
  expect(app.accessibility(trigger)?.expanded).toBe(false);
});

test("the touch footer copies the whole turn and dismisses its action sheet", async () => {
  const app = await openState("touch-footer");
  const id = `${unit}-touch-footer`;
  const more = `id:${id}-footer-more`;
  const copy = `id:${id}-footer-sheet-copy`;
  expect(app.accessibility(more)?.name).toBe("More actions");
  await app.press(more);
  await app.waitFor(copy);
  expect(app.accessibility(copy)?.name).toBe("Copy answer");
  await app.press(copy);
  await app.waitUntil(() => probeCount(app, `${id}:copy-turn`) === 1);
  expect(probeCount(app, `${id}:copy-message`)).toBe(0);
  expect(app.count(copy)).toBe(0);
});

test("peek hides the footer and other message actions", async () => {
  const app = await openState("peek-hides-footer");
  expect(app.texts()).toContain(assistantMessageText);
  expect(app.count(`id:${unit}-peek-hides-footer-footer`)).toBe(0);
  expect(app.count("role:button[Copy answer]")).toBe(0);
});
