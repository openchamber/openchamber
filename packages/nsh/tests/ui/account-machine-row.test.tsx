import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { accountMachineRowStates } from "../../src/ui/account-machine-row.states";
import reactDark from "../../units/account-machine-row/react.dark.layout.json";
import reactLight from "../../units/account-machine-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...accountMachineRowStates];

describe("AccountMachineRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("account-machine-row", { colorScheme: scheme });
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
    const app = await openUnit("account-machine-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a connected machine draws no row", async () => {
    const app = await openUnit("account-machine-row");
    expect(app.count("id:account-machine-row-connected")).toBe(0);
  });

  test("connect shows for a connectable machine with a server, presses once, and is disabled while busy", async () => {
    const app = await openUnit("account-machine-row");
    expect(app.count("id:account-machine-row-no-server-connect")).toBe(0);
    expect(app.count("id:account-machine-row-connecting-connect")).toBe(0);
    expect(app.accessibility("id:account-machine-row-not-connected-connect")?.role).toBe("button");
    await app.press("id:account-machine-row-not-connected-connect");
    expect(probeCount(app, "account-machine-row-not-connected:connect")).toBe(1);
    expect(app.enabled("id:account-machine-row-busy-connect")).toBe(false);
  });

  test("the state line carries the error after a dot", async () => {
    const app = await openUnit("account-machine-row");
    const texts = app.texts();
    expect(texts.some((text) => text.endsWith(" · Timed out"))).toBe(true);
  });

  test("the actions menu is named after the machine and switches the window once", async () => {
    const app = await openUnit("account-machine-row");
    expect(app.count("id:account-machine-row-not-connected-actions")).toBe(0);
    const trigger = app.accessibility("id:account-machine-row-no-route-actions");
    expect(trigger?.role).toBe("button");
    expect(trigger?.label).toContain("Phone");
    await app.press("id:account-machine-row-no-route-actions");
    await app.press("id:account-machine-row-no-route-switch-window");
    expect(probeCount(app, "account-machine-row-no-route:window")).toBe(1);
  });
});
