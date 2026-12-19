import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { receivedPage, sharedPagesListStates, waitingPage } from "../../src/ui/shared-pages-list.states";
import reactDark from "../../units/shared-pages-list/react.dark.layout.json";
import reactLight from "../../units/shared-pages-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

const states = sharedPagesListStates.flat();
const receivedOnly = "shared-pages-list-received-only";
const both = "shared-pages-list-both";
const error = "shared-pages-list-error";

const row = (id: string, pageId = receivedPage.receivedId) => `id:${id}-row-${pageId}`;
const openChat = (id: string) => `id:${id}-waiting-open-${waitingPage.sessionId}-${waitingPage.callId}`;
const retry = `id:${error}-retry`;
const receivedCall = (id: string) => `${id}:received:${JSON.stringify(receivedPage)}:${receivedPage.title}`;
const sessionCall = (id: string) => `${id}:session:${waitingPage.sessionId}`;

async function openSharedPagesList(scheme: "light" | "dark" = "light") {
  const app = await openUnit("shared-pages-list", { colorScheme: scheme });
  await app.waitUntil(() => app.count(row(receivedOnly)) === 1);
  return app;
}

describe("SharedPagesList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openSharedPagesList(scheme);
      for (const { id } of states) {
        const testIDs = [id, `${id}-frame`];
        for (const testID of testIDs) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React did not render ${testID}`);
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openSharedPagesList();
    const referenceTexts = reactLight.nodes
      .map((node: { text?: string }) => node.text)
      .filter((text: string | undefined) => text?.trim());
    expect(referenceTexts.length).toBeGreaterThan(0);
    const text = app.texts().join(" ");
    for (const expected of referenceTexts) expect(text).toContain(expected);
  });

  test("only captions received pages when waiting answers and received rows coexist", async () => {
    const app = await openSharedPagesList();
    for (const state of states) {
      const { id, waitingPages, waitingTurnedOff, receivedPages, receivedTurnedOff } = state;
      const waiting = !waitingTurnedOff && Boolean(waitingPages?.length);
      expect(app.count(`id:${id}-waiting`)).toBe(waiting ? 1 : 0);
      expect(app.count(`id:${id}-received`)).toBe(waiting && !receivedTurnedOff && receivedPages?.length ? 1 : 0);
      for (const page of receivedPages ?? []) {
        const control = row(waiting ? `${id}-received` : id, page.receivedId);
        if (receivedTurnedOff) {
          expect(app.count(control)).toBe(0);
          continue;
        }
        expect(app.accessibility(control)).toMatchObject({
          role: "button",
          name: `${page.title} ${page.host} Non ouverte`,
        });
      }
      if (waiting) expect(app.accessibility(openChat(id))).toMatchObject({ role: "button", name: "Ouvrir le chat" });
    }
    expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Réessayer" });
    expect(app.count("id:shared-pages-list-waiting-with-error-received-retry")).toBe(0);
  });

  test("a press opens the exact received page or chat once and Retry reloads once", async () => {
    const app = await openSharedPagesList();
    await expectHoverFill(app, reactLight, `${receivedOnly}-row-${receivedPage.receivedId}`);
    expect(probeCount(app, receivedCall(receivedOnly))).toBe(0);
    await app.press(row(receivedOnly));
    await app.press(openChat(both));
    await app.press(row(`${both}-received`));
    await app.press(retry);
    await app.waitUntil(() => app.count(row(error)) === 1);
    expect(app.count(retry)).toBe(0);
    expect(probeCount(app, receivedCall(receivedOnly))).toBe(1);
    expect(probeCount(app, receivedCall(both))).toBe(1);
    expect(probeCount(app, sessionCall(both))).toBe(1);
    expect(probeCount(app, `${error}:retry`)).toBe(1);
  });

  test("keyboard reaches received pages, Retry, and the waiting section in visual order", async () => {
    const app = await openSharedPagesList();
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, receivedCall(receivedOnly))).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count(row(error)) === 1);
    expect(probeCount(app, `${error}:retry`)).toBe(1);

    const combined = await openSharedPagesList();
    for (let index = 0; index < 4; index += 1) await combined.keyboard.press("tab");
    await combined.keyboard.press("enter");
    expect(probeCount(combined, sessionCall(both))).toBe(1);
    await combined.keyboard.press("tab");
    await combined.keyboard.press("space");
    expect(probeCount(combined, receivedCall(both))).toBe(1);
  });
});
