import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { providerAccountsStates } from "../../src/ui/provider-accounts.states";
import reactDark from "../../units/provider-accounts/react.dark.layout.json";
import reactLight from "../../units/provider-accounts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const WORK = "crd_018f2a3b4c5d6e7f8091a2b3";
const PERSONAL = "crd_018f2a3b4c6e7f8091a2b3c4";
const row = (state: string, id: string) => `provider-accounts-${state}-${id}`;

describe("ProviderAccounts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every list and row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("provider-accounts", { colorScheme: scheme });
      const ids = providerAccountsStates.flatMap((state) => [
        state.id,
        ...state.connections.map((connection) => (connection.type === "env" ? `${state.id}-env-${connection.name}` : `${state.id}-${connection.id}`)),
      ]);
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
    const app = await openUnit("provider-accounts");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each account says how it signs in; the environment variable says so; the active one is marked", async () => {
    const app = await openUnit("provider-accounts");
    const texts = app.texts();
    for (const text of ["Work", "Personal", "ANTHROPIC_API_KEY", "Signed in", "API key", "Environment variable", "Active", "API key · not in use"]) {
      expect(texts).toContain(text);
    }
    expect(app.count(`id:${row("base", WORK)}-active`)).toBe(1);
    expect(app.count(`id:${row("base", PERSONAL)}-active`)).toBe(0);
  });

  test("accounts sharing a label say when each was added", async () => {
    const app = await openUnit("provider-accounts");
    const texts = app.texts();
    expect(texts.some((text) => text.startsWith("Signed in · added "))).toBe(true);
    expect(texts.some((text) => text.startsWith("External credentials · added "))).toBe(true);
  });

  test("an unused account is dimmed and offers no Use", async () => {
    const app = await openUnit("provider-accounts");
    expect(app.viewStyle(`id:${row("unused", PERSONAL)}`)?.opacity).toBe(Math.fround(0.6));
    expect(app.count(`id:${row("unused", PERSONAL)}-use`)).toBe(0);
  });

  test("Use switches to that account once", async () => {
    const app = await openUnit("provider-accounts");
    const use = app.accessibility(`id:${row("base", PERSONAL)}-use`);
    expect(use?.role).toBe("button");
    expect(use?.name).toBe("Use Personal");
    await app.press(`id:${row("base", PERSONAL)}-use`);
    expect(probeCount(app, `provider-accounts-base:onActivate:${PERSONAL}`)).toBe(1);
  });

  test("Check / renew renews the signed-in account once", async () => {
    const app = await openUnit("provider-accounts");
    expect(app.accessibility(`id:${row("base", WORK)}-check-renew`)?.name).toBe("Check and renew Work");
    await app.press(`id:${row("base", WORK)}-check-renew`);
    expect(probeCount(app, `provider-accounts-base:onRenew:${WORK}`)).toBe(1);
  });

  test("an account that needs signing in shows the server's message and a Sign in that opens its link once", async () => {
    const app = await openUnit("provider-accounts");
    expect(app.texts()).toContain("The session expired. Sign in again to keep using this account.");
    expect(app.accessibility(`id:${row("needs-auth", WORK)}-sign-in`)?.name).toBe("Sign in again to Work");
    expect(app.count(`id:${row("needs-auth", WORK)}-check-renew`)).toBe(0);
    await app.press(`id:${row("needs-auth", WORK)}-sign-in`);
    expect(probeCount(app, "provider-accounts-needs-auth:openExternalUrl:https://example.com/sign-in")).toBe(1);
    await app.press("id:provider-accounts-needs-auth-env-ANTHROPIC_API_KEY-sign-in");
    expect(probeCount(app, "provider-accounts-needs-auth:openExternalUrl:https://example.com/keys")).toBe(1);
  });

  test("renew results show under each account, and an expired one offers Sign in again with its method", async () => {
    const app = await openUnit("provider-accounts");
    const texts = app.texts();
    for (const text of ["Sign-in renewed.", "Sign-in expired. Sign in again.", "This sign-in can't be renewed here.", "Couldn't check sign-in. Try again."]) {
      expect(texts).toContain(text);
    }
    const team = "crd_018f2a3b4c7e7f8091a2b3c5";
    await app.press(`id:${row("renew", team)}-sign-in-again`);
    expect(probeCount(app, `provider-accounts-renew:onReauthenticate:${team}:oauth-browser`)).toBe(1);
    expect(app.count(`id:${row("renew", team)}-check-renew`)).toBe(0);
  });

  test("while an account switches, every button of the list is disabled", async () => {
    const app = await openUnit("provider-accounts");
    for (const id of [`${row("busy", PERSONAL)}-use`, `${row("busy", WORK)}-check-renew`, `${row("busy", WORK)}-menu-trigger`]) {
      expect(app.accessibility(`id:${id}`)?.disabled).toBe(true);
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, `provider-accounts-busy:onActivate:${PERSONAL}`)).toBe(0);
  });

  test("the actions menu renames: a changed name is saved once, the same name and Escape cancel", async () => {
    const app = await openUnit("provider-accounts");
    const trigger = `id:${row("base", WORK)}-menu-trigger`;
    expect(app.accessibility(trigger)?.name).toBe("Actions for Work");
    await app.press(trigger);
    await app.press(`id:${row("base", WORK)}-menu-rename`);
    expect(app.count(`id:${row("base", WORK)}-rename`)).toBe(1);
    await app.type("label:Account name", " laptop");
    await app.press(`id:${row("base", WORK)}-rename-save`);
    expect(probeCount(app, `provider-accounts-base:onRename:${WORK}:Work laptop`)).toBe(1);
    expect(app.count(`id:${row("base", WORK)}-rename`)).toBe(0);

    await app.press(trigger);
    await app.press(`id:${row("base", WORK)}-menu-rename`);
    await app.press(`id:${row("base", WORK)}-rename-save`);
    expect(probeCount(app, `provider-accounts-base:onRename:${WORK}:Work`)).toBe(0);
    expect(app.count(`id:${row("base", WORK)}-rename`)).toBe(0);

    await app.press(trigger);
    await app.press(`id:${row("base", WORK)}-menu-rename`);
    await app.press(`id:${row("base", WORK)}-rename-cancel`);
    expect(app.count(`id:${row("base", WORK)}-rename`)).toBe(0);
  });

  test("the actions menu removes the account once", async () => {
    const app = await openUnit("provider-accounts");
    await app.press(`id:${row("base", PERSONAL)}-menu-trigger`);
    await app.press(`id:${row("base", PERSONAL)}-menu-remove`);
    expect(probeCount(app, `provider-accounts-base:onRemove:${PERSONAL}`)).toBe(1);
  });
});
