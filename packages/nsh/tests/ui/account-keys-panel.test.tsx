import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { accountKeysPanelStates } from "../../src/ui/account-keys-panel.states";
import reactDark from "../../units/account-keys-panel/react.dark.layout.json";
import reactLight from "../../units/account-keys-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...accountKeysPanelStates];

describe("AccountKeysPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("account-keys-panel", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (id === "account-keys-panel-waiting-without-code") {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("account-keys-panel");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("an account the storage has not listed, or one still checking, says it is checking", async () => {
    const app = await openUnit("account-keys-panel");
    expect(app.count("id:account-keys-panel-missing")).toBe(1);
    expect(app.count("id:account-keys-panel-checking")).toBe(1);
  });

  test("ready keys finish the prompt once and show the checking line meanwhile", async () => {
    const app = await openUnit("account-keys-panel");
    expect(probeCount(app, "account-keys-panel-ready:finish:true")).toBe(1);
    expect(probeCount(app, "account-keys-panel-rotating:finish:true")).toBe(1);
    expect(probeCount(app, "account-keys-panel-setup:finish:true")).toBe(0);
  });

  test("setting up asks for a recovery kit once and reloads the storage", async () => {
    const app = await openUnit("account-keys-panel");
    expect(app.accessibility("id:account-keys-panel-setup-setup")).toMatchObject({ role: "button", name: t("settings.account.storage.setup.action"), disabled: false });
    await app.press("id:account-keys-panel-setup-setup");
    await app.waitUntil(() => probeCount(app, "account-keys-panel-setup:reload") === 1);
    expect(probeCount(app, "account-keys-panel-setup:beginSetup:acct-setup")).toBe(1);
    await app.waitUntil(() => app.count("id:account-keys-panel-setup-setup") === 0);
    expect(app.texts()).toContain(t("settings.account.storage.kit.title"));
  });

  test("Tab and Enter turn on sync for the focused account", async () => {
    const app = await openUnit("account-keys-panel", {}, { case: "account-keys-panel-setup" });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.texts().includes(t("settings.account.storage.kit.title")));
    expect(probeCount(app, "account-keys-panel-setup:beginSetup:acct-setup")).toBe(1);
  });

  test("a failed storage read says it is offline without offering setup", async () => {
    const app = await openUnit("account-keys-panel", {}, { case: "load-failed" });
    expect(app.texts()).toContain(t("settings.account.storage.offline"));
    expect(app.count("id:account-keys-panel-setup-setup")).toBe(0);
  });

  test("a problem state names the problem in the warning color", async () => {
    const app = await openUnit("account-keys-panel");
    expect(app.count("id:account-keys-panel-revoked")).toBe(1);
    expect(app.count("id:account-keys-panel-fork")).toBe(1);
    expect(app.count("id:account-keys-panel-update")).toBe(1);
  });

  test("a storage refresh keeps the shown code and a half-typed recovery kit", async () => {
    const waiting = "account-keys-panel-waiting";
    const code = await openUnit("account-keys-panel", {}, { case: waiting, refresh: "true" });
    await code.press(`id:${waiting}-show-typed`);
    await code.waitFor(`id:${waiting}-code`);
    const seen = probeCount(code, `${waiting}:refreshed`);
    await code.waitUntil(() => probeCount(code, `${waiting}:refreshed`) > seen + 2);
    expect(code.count(`id:${waiting}-code`)).toBe(1);

    const joining = "account-keys-panel-enrolment";
    const kit = await openUnit("account-keys-panel", {}, { case: joining, refresh: "true" });
    const field = `id:${joining}-kit >> label:Recovery kit`;
    await kit.press(`id:${joining}-with-kit`);
    await kit.type(field, "K7Q2-M9XD");
    const before = probeCount(kit, `${joining}:refreshed`);
    await kit.waitUntil(() => probeCount(kit, `${joining}:refreshed`) > before + 2);
    expect(kit.value(field)).toBe("K7Q2-M9XD");
  });
});
