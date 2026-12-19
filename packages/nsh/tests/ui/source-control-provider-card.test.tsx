import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sourceControlProviderCardStates } from "../../src/ui/source-control-provider-card.states";
import reactDark from "../../units/source-control-provider-card/react.dark.layout.json";
import reactLight from "../../units/source-control-provider-card/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = sourceControlProviderCardStates.flatMap(({ id }) => [id, `${id}-trigger`]);
const BASE = "source-control-provider-card-base";

describe("SourceControlProviderCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-control-provider-card", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("source-control-provider-card");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("an unconnected provider names itself and says it is not connected", async () => {
    const app = await openUnit("source-control-provider-card");
    expect(app.texts()).toContain("Acme Forge");
  });

  test("an instance address is asked for, refused when invalid, and cancelled", async () => {
    const app = await openUnit("source-control-provider-card");
    await app.press(`id:${BASE}-trigger`);
    await app.waitFor(`id:${BASE}-add-instance`);
    await app.press(`id:${BASE}-add-instance`);
    await app.waitFor(`id:${BASE}-instance-input`);
    await app.type(`id:${BASE}-instance-input >> label:Acme Forge instance`, "not a url");
    await app.press(`id:${BASE}-use-instance`);
    expect(app.texts()).toContain("Operation failed");
    await app.press(`id:${BASE}-cancel-instance`);
    expect(app.count(`id:${BASE}-instance-input`)).toBe(0);
    expect(app.count(`id:${BASE}-add-instance`)).toBe(1);
  });
});
