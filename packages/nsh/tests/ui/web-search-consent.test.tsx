import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { WEB_SEARCH_CONSENT_OFFLINE_PARAM, webSearchConsentStates } from "../../src/ui/web-search-consent.states";
import reactDark from "../../units/web-search-consent/react.dark.layout.json";
import reactLight from "../../units/web-search-consent/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...webSearchConsentStates];
const UNIT = "web-search-consent";
const CARD = "web-search-consent-card-choice";

describe("WebSearchConsent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    // React's reading lists the buttons on their own and leaves their labels out of the card's text.
    const buttons = reactLight.nodes.filter(({ testID }) => /-(option-\w+|not-now)$/.test(testID));
    const card = texts.filter((text) => !buttons.some((button) => button.text === text));
    for (const node of reactLight.nodes) {
      if (buttons.includes(node)) expect({ id: node.testID, name: app.accessibility(`id:${node.testID}`)?.name }).toEqual({ id: node.testID, name: node.text });
      else if (node.text) expectReactText(card, node.text);
    }
  });

  test("the choice step names its three answers and the provider step its providers", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const text of ["Allow web search?", "Allow", "Not now", "Choose a search provider", "Exa", "Brave Search"]) expect(texts).toContain(text);
  });

  test("an answer replies with the field's value once; Not now cancels once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${CARD}-option-allow`);
    await app.waitUntil(() => probeCount(app, `${CARD}:reply:allow`) === 1);
    await app.press(`id:${CARD}-not-now`);
    await app.waitUntil(() => probeCount(app, `${CARD}:cancel`) === 1);
    await app.press("id:web-search-consent-card-provider-option-brave");
    await app.waitUntil(() => probeCount(app, "web-search-consent-card-provider:reply:brave") === 1);
  });

  test("an outage disables every answer and says to reconnect", async () => {
    const app = await openUnit(UNIT, {}, { [WEB_SEARCH_CONSENT_OFFLINE_PARAM]: "true" });
    expect(app.enabled(`id:${CARD}-option-allow`)).toBe(false);
    expect(app.enabled(`id:${CARD}-not-now`)).toBe(false);
    expect(app.texts()).toContain("Reconnect to submit");
  });

  test("the answers are buttons named by their labels", async () => {
    const app = await openUnit(UNIT);
    const allow = app.accessibility(`id:${CARD}-option-allow`);
    expect(allow?.role).toBe("button");
    expect(allow?.name).toBe("Allow");
  });
});
