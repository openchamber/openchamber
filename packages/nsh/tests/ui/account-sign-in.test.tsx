import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { accountSignInStates } from "../../src/ui/account-sign-in.states";
import reactDark from "../../units/account-sign-in/react.dark.layout.json";
import reactLight from "../../units/account-sign-in/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...accountSignInStates];

describe("AccountSignIn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("account-sign-in", { colorScheme: scheme });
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
    const app = await openUnit("account-sign-in");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the sign-in button is named and starts the sign-in once", async () => {
    const app = await openUnit("account-sign-in");
    const button = app.accessibility("id:account-sign-in-offered-sign-in");
    expect({ role: button?.role, label: button?.label }).toEqual({ role: "button", label: t("sessionAuth.account.signIn") });
    await app.press("id:account-sign-in-offered-sign-in");
    expect(probeCount(app, "account-sign-in-offered:sign-in")).toBe(1);
  });

  test("nothing is offered when the server does not offer account sign-in", async () => {
    const app = await openUnit("account-sign-in");
    expect(app.count("id:account-sign-in-unavailable")).toBe(0);
    expect(app.count("id:account-sign-in-unreported")).toBe(0);
  });

  test("a removed browser says so as an alert", async () => {
    const app = await openUnit("account-sign-in");
    expect(app.accessibility("id:account-sign-in-removed-message")?.role).toBe("alert");
    expect(app.texts()).toContain(t("sessionAuth.account.browser.problem.removed"));
    expect(app.count("id:account-sign-in-offered-message")).toBe(0);
  });

  test("a returned login error names a known reason or falls back to the generic failure", async () => {
    const known = await openUnit("account-sign-in", {}, { error: "expired" });
    expect(known.texts()).toContain(t("sessionAuth.account.error.expired"));
    const unknown = await openUnit("account-sign-in", {}, { error: "something_else" });
    expect(unknown.texts()).toContain(t("sessionAuth.account.error.failed"));
  });

  test("without browser keys it explains the secure origin instead of the button", async () => {
    const app = await openUnit("account-sign-in", {}, { keys: "none" });
    expect(app.count("id:account-sign-in-offered-sign-in")).toBe(0);
    expect(app.texts()).toContain(t("sessionAuth.account.needsSecureOrigin"));
  });
});
