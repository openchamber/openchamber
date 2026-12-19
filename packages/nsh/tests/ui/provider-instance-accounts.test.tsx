import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/provider-instance-accounts/react.dark.layout.json";
import reactLight from "../../units/provider-instance-accounts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "provider-instance-accounts";
const TOKEN = `${P}-token`;
const CONNECTED = `${P}-connected`;
const CHOOSER = `${P}-chooser`;
const UNREACHABLE = `${P}-unreachable`;

const openAccounts = () => openUnit(P, { height: 4000 });

describe("ProviderInstanceAccounts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme, height: 4000 });
      await app.waitFor(`id:${CHOOSER}-connect-device`);
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CHOOSER}-connect-device`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the instance shows without its scheme, and a disconnected one says so", async () => {
    const app = await openAccounts();
    expect(app.texts()).toContain("forge.example.com");
    expect(app.texts()).toContain(t("settings.sourceControl.provider.status.notConnected"));
  });

  test("a token provider asks for the username and token, and saving waits for both", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${TOKEN}-token`);
    expect(app.shows(`id:${TOKEN}-username`)).toBe(true);
    expect(app.accessibility(`id:${TOKEN}-token-save`)?.disabled).toBe(true);
    await app.type(`id:${TOKEN}-token`, "glpat-secret");
    expect(app.accessibility(`id:${TOKEN}-token-save`)?.disabled).toBe(true);
    await app.type(`id:${TOKEN}-username`, "octo-cat");
    await app.waitUntil(() => app.accessibility(`id:${TOKEN}-token-save`)?.disabled === false);
    await app.press(`id:${TOKEN}-token-save`);
    await app.waitUntil(() => probeCount(app, `${TOKEN}:authSetToken:glpat-secret`) === 1);
    await app.waitUntil(() => probeCount(app, `${TOKEN}:saved`) === 1);
  });

  test("the create-token link opens the provider's token page", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${TOKEN}-create-token`);
    await app.press(`id:${TOKEN}-create-token`);
    expect(probeCount(app, `${TOKEN}:open:https://forge.example.com/user/settings/applications`)).toBe(1);
  });

  test("a connected instance lists its accounts and offers to add another", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CONNECTED}-add-account`);
    expect(app.shows(`id:${CONNECTED}-accounts`)).toBe(true);
    expect(app.count(`id:${CONNECTED}-connect`)).toBe(0);
    await app.press(`id:${CONNECTED}-add-account`);
    await app.waitFor(`id:${CONNECTED}-connect`);
    await app.press(`id:${CONNECTED}-cancel-add`);
    await app.waitFor(`id:${CONNECTED}-connect`, { state: "gone" });
  });

  test("removing an account disconnects it once", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CONNECTED}-remove-acct_oauth`);
    await app.press(`id:${CONNECTED}-remove-acct_oauth`);
    await app.waitUntil(() => probeCount(app, `${CONNECTED}:authDisconnect:acct_oauth`) === 1);
  });

  test("an account that needs authentication offers to re-authenticate", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CONNECTED}-reauthenticate-acct_pat`);
    expect(app.count(`id:${CONNECTED}-reauthenticate-acct_oauth`)).toBe(0);
  });

  test("the CLI can be turned off", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CONNECTED}-toggle-cli`);
    await app.press(`id:${CONNECTED}-toggle-cli`);
    await app.waitUntil(() => probeCount(app, `${CONNECTED}:authSetCliDisabled:true`) === 1);
  });

  test("the SSH URL saves only once it changed", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CONNECTED}-ssh-url-save`);
    expect(app.accessibility(`id:${CONNECTED}-ssh-url-save`)?.disabled).toBe(true);
    await app.type(`id:${CONNECTED}-ssh-url`, "0");
    await app.waitUntil(() => app.accessibility(`id:${CONNECTED}-ssh-url-save`)?.disabled === false);
    await app.press(`id:${CONNECTED}-ssh-url-save`);
    await app.waitUntil(() => probeCount(app, `${CONNECTED}:authSetSshUrl:ssh://git@git.northwind.example:22220`) === 1);
  });

  test("with device and token both available, the device flow starts and shows its code", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${CHOOSER}-connect-device`);
    await app.press(`id:${CHOOSER}-connect-device`);
    await app.waitUntil(() => probeCount(app, `${CHOOSER}:authStart`) === 1);
    await app.waitUntil(() => probeCount(app, `${CHOOSER}:open:https://forge.example.com/device`) === 1);
    await app.waitUntil(() => app.texts().includes("WDJB-MJHT"));
  });

  test("an unreachable provider says the operation failed and offers a retry", async () => {
    const app = await openAccounts();
    await app.waitFor(`id:${UNREACHABLE}-retry`);
    expect(app.texts()).toContain(t("settings.sourceControl.instance.status.operationFailed"));
    expect(app.accessibility(`id:${UNREACHABLE}-retry`)?.name).toBe(t("sessionAuth.error.retry"));
  });
});
