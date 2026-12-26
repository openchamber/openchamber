import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { sharedPageCardStates } from "../../src/ui/shared-page-card.states";
import reactDark from "../../units/shared-page-card/react.dark.layout.json";
import reactLight from "../../units/shared-page-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sharedPageCardStates];
const PARTS = ["title", "plan", "plan-0", "plan-1", "plan-2", "summary", "message-text", "recipients", "status", "message", "open", "send", "reload", "recipient-r1", "recipient-r2"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("SharedPageCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("shared-page-card", { colorScheme: scheme });
      for (const id of ids) {
        // React's fixture leaves the Retry button without an id.
        if (id === "shared-page-card-error-reload") continue;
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
    const app = await openUnit("shared-page-card");
    expectReactTexts(app, reactLight.nodes);
  });

  test("the message draft has React's field, four rows high, light and dark", async () => {
    for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
      const app = await openUnit("shared-page-card", { colorScheme });
      for (const part of ["", "-message", "-message-field", "-send"]) {
        const id = `shared-page-card-draft${part}`;
        const node = react.nodes.find(({ testID }: { testID: string | null }) => testID === id);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: node?.bounds.height, fill: node?.background,
        });
      }
    }
  });

  test("a ready page offers Open and lists its recipients", async () => {
    const app = await openUnit("shared-page-card");
    expect(app.accessibility("id:shared-page-card-base-open")?.name).toBe("Open");
    expect(app.count("id:shared-page-card-base-recipient-r1")).toBe(1);
    expect(app.count("id:shared-page-card-base-recipient-r2")).toBe(1);
    expect(app.count("id:shared-page-card-base-summary")).toBe(1);
  });

  test("a sent message shows its text, a draft shows the editor instead", async () => {
    const app = await openUnit("shared-page-card");
    expect(app.count("id:shared-page-card-message-message-text")).toBe(1);
    expect(app.count("id:shared-page-card-message-message")).toBe(0);
    expect(app.count("id:shared-page-card-draft-message-text")).toBe(0);
    expect(app.value("id:shared-page-card-draft-message")).toBe("Draft text for the team");
  });

  test("sending a draft sends the trimmed text once and takes the answer", async () => {
    const app = await openUnit("shared-page-card");
    await app.press("id:shared-page-card-draft-send");
    await app.waitUntil(() => probeCount(app, "shared-page-card-draft:send:Draft text for the team") === 1);
    await app.waitUntil(() => probeCount(app, "shared-page-card-draft:accept") === 1);
  });

  test("a plan lists its steps and a step with detail opens", async () => {
    const app = await openUnit("shared-page-card");
    expect(app.count("id:shared-page-card-plan-plan-2")).toBe(1);
    expect(app.count("text:No merges after the freeze except fixes.")).toBe(0);
    await app.press("id:shared-page-card-plan-plan-0 >> role:button");
    expect(app.count("text:No merges after the freeze except fixes.")).toBe(1);
  });

  test("without a group the card says it is loading, failed with a retry, or is missing", async () => {
    const app = await openUnit("shared-page-card");
    expect(app.count("id:shared-page-card-loading-status")).toBe(1);
    expect(app.count("id:shared-page-card-missing-reload")).toBe(0);
    await app.press("id:shared-page-card-error-reload");
    expect(probeCount(app, "shared-page-card-error:reload")).toBe(1);
  });
});
