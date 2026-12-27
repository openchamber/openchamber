import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { chatQuoteHighlightLayerStates, COMMENT, highlightID, MESSAGE_ID, QUOTE_TEXT } from "../../src/ui/chat-quote-highlight-layer.states";
import reactDark from "../../units/chat-quote-highlight-layer/react.dark.layout.json";
import reactLight from "../../units/chat-quote-highlight-layer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("chat-quote-highlight-layer", {}, { only });
const quoteFlashes = (app: App) => app.shows(`text:${QUOTE_TEXT}`) && app.spanStyle(`text:${QUOTE_TEXT}`).backgroundColor !== undefined;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`transcript frames match React in ${colorScheme}`, async () => {
    const app = await openUnit("chat-quote-highlight-layer", { colorScheme });
    for (const { id } of chatQuoteHighlightLayerStates) {
      const testID = highlightID(id);
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
      expect({ testID, found: !!node }).toEqual({ testID, found: true });
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: node?.background ?? null,
      });
    }
    expect(reference.nodes.some((node: { text?: string }) => Boolean(node.text))).toBe(true);
    for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });
}

test("loads and scrolls to an older message, then waits for its rendered quote", async () => {
  const app = await open("pending");
  const id = highlightID("pending");
  await app.press("id:reveal");
  expect(probeCount(app, `${id}:load:${MESSAGE_ID}`)).toBe(1);
  expect(probeCount(app, `${id}:scroll:${MESSAGE_ID}`)).toBe(1);
  expect(quoteFlashes(app)).toBe(false);
  const reads = probeCount(app, `${id}:resolve:${MESSAGE_ID}`);
  await app.press("id:unrelated");
  expect(probeCount(app, `${id}:resolve:${MESSAGE_ID}`)).toBe(reads);
  await app.press("id:ready");
  await app.waitUntil(() => quoteFlashes(app));
  expect(probeCount(app, `${id}:reveal:${QUOTE_TEXT}`)).toBe(1);
});

test("an already mounted UI-rendered quote is revealed within the page without a message scroll", async () => {
  const app = await open("ui-page");
  const id = highlightID("ui-page");
  await app.press("id:reveal");
  await app.waitUntil(() => quoteFlashes(app));
  expect(probeCount(app, `${id}:scroll:${MESSAGE_ID}`)).toBe(0);
  expect(probeCount(app, `${id}:reveal:${QUOTE_TEXT}`)).toBe(1);
});

for (const control of ["supersede", "switch", "interrupt", "unmount", "changed"]) {
  test(`${control} prevents a pending quote from flashing late`, async () => {
    const app = await open("pending");
    const id = highlightID("pending");
    await app.press("id:reveal");
    await app.press(`id:${control}`);
    await app.press("id:ready");
    expect(probeCount(app, `${id}:reveal:${QUOTE_TEXT}`)).toBe(0);
    expect(quoteFlashes(app)).toBe(false);
  });
}

test("a load cancelled by user intent or unmount cannot scroll after it completes", async () => {
  for (const control of ["interrupt", "unmount"]) {
    const app = await open("plain");
    await app.press("id:held");
    await app.press(`id:${control}`);
    await app.press("id:finish-load");
    expect(probeCount(app, `${highlightID("plain")}:scroll:held`)).toBe(0);
  }
});

test("missing and rejected history do not result in a scroll", async () => {
  const app = await open("plain");
  for (const control of ["missing", "failed"]) {
    await app.press(`id:${control}`);
    expect(probeCount(app, `${highlightID("plain")}:load:${control}`)).toBe(1);
    expect(probeCount(app, `${highlightID("plain")}:scroll:${control}`)).toBe(0);
  }
});

test("touching a marked quote toggles its comment without changing the mark", async () => {
  const app = await open("marked");
  await app.press("id:tap-mark");
  await app.waitUntil(() => app.texts().includes(COMMENT));
  await app.press("id:tap-mark");
  await app.waitUntil(() => !app.texts().includes(COMMENT));
  expect(probeCount(app, `${highlightID("marked")}:remove`)).toBe(0);
});

test("a press anywhere outside the comment and its mark closes it", async () => {
  const app = await open("marked");
  await app.press("id:tap-mark");
  await app.waitUntil(() => app.texts().includes(COMMENT));
  await app.press("label:Edit comment");
  await app.waitUntil(() => app.shows("label:Save comment"));
  await app.press("id:unrelated");
  await app.waitUntil(() => !app.shows("label:Save comment"));
  expect(probeCount(app, `${highlightID("marked")}:remove`)).toBe(0);
});
