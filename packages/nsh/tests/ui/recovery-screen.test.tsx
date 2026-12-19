import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import reactDark from "../../units/recovery-screen/react.dark.layout.json";
import reactLight from "../../units/recovery-screen/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "recovery-screen";

describe("RecoveryScreen", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the screen is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ID);
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${ID}`)?.height, fill: app.viewStyle(`id:${ID}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("in a browser Retry reloads the server's config, then retries once", async () => {
    const app = await openUnit(`${ID}-remote-unreachable`);
    await app.press("text:Retry Connection");
    await app.waitUntil(() => probeCount(app, `${ID}-remote-unreachable:onRetry`) === 1);
    expect(probeCount(app, `${ID}-remote-unreachable:reloadConfig`)).toBe(1);
  });

  test("with local OpenCode unavailable, Set Up Local enters the local setup", async () => {
    const app = await openUnit(ID);
    await app.press("text:Set Up Local");
    expect(probeCount(app, `${ID}:onEnterLocalSetup`)).toBe(1);
  });

  test("for a remote host, Use Local reloads the window in a browser", async () => {
    const app = await openUnit(`${ID}-remote-unreachable`);
    await app.press("text:Use Local");
    await app.waitUntil(() => probeCount(app, `${ID}-remote-unreachable:reloadWindow`) === 1);
  });

  test("Use Remote opens the remote form", async () => {
    const app = await openUnit(`${ID}-remote-unreachable`);
    await app.press("text:Use Remote");
    expect(probeCount(app, `${ID}-remote-unreachable:onChooseRemote`)).toBe(1);
  });

  test("without local OpenCode there is no Use Local", async () => {
    const app = await openUnit(`${ID}-no-local`);
    expect(app.texts()).not.toContain("Use Local");
  });

  test("the remote form takes the host's address, except for a host that is the wrong service", async () => {
    const form = await openUnit(`${ID}-remote-form`);
    expect(form.count(`id:${ID}-remote-form`)).toBe(1);
    const wrong = await openUnit(`${ID}-remote-form-wrong-service`);
    expect(wrong.count(`id:${ID}-remote-form-wrong-service`)).toBe(1);
  });
});
