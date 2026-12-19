import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { FAILED_MESSAGE, providerOAuthMethodsStates } from "../../src/ui/provider-o-auth-methods.states";
import reactDark from "../../units/provider-o-auth-methods/react.dark.layout.json";
import reactLight from "../../units/provider-o-auth-methods/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...providerOAuthMethodsStates];
const id = (state: string, part: string) => `id:provider-o-auth-methods-${state}-${part}`;

describe("ProviderOAuthMethods", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("provider-o-auth-methods", { colorScheme: scheme });
      await app.waitFor(id("failed", "fail-failed-message"));
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) continue;
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("provider-o-auth-methods");
    await app.waitFor(id("failed", "fail-failed-message"));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("every method has its label and a Connect button, and nothing starts by itself without autoStart", async () => {
    const app = await openUnit("provider-o-auth-methods");
    for (const method of ["auto", "code", "external"]) {
      expect(app.accessibility(id("idle", `${method}-connect`))?.name).toBe("Connect");
      expect(app.accessibility(id("idle", `${method}-connect`))?.role).toBe("button");
      expect(probeCount(app, `provider-o-auth-methods-idle:connect:${method}`)).toBe(0);
    }
    expect(app.accessibility(id("idle", "auto-label"))?.name).toBe("Sign in with a browser");
    expect(app.accessibility(id("narrow", "auto-connect"))?.name).toBe("Connect account");
  });

  test("a method with questions asks them first and refuses to continue while a required one is empty", async () => {
    const app = await openUnit("provider-o-auth-methods");
    expect(app.shows(id("prompting", "pending-prompting"))).toBe(true);
    await app.press(id("prompting", "pending-continue"));
    expect(app.accessibility(id("prompting", "pending-prompt-error"))?.name).toBe("Fill in “Workspace” to continue");
    expect(probeCount(app, "provider-o-auth-methods-prompting:connect:pending")).toBe(0);
    await app.press(id("prompting", "pending-cancel"));
    expect(app.count(id("prompting", "pending-prompting"))).toBe(0);
    expect(probeCount(app, "provider-o-auth-methods-prompting:cancelled")).toBe(1);
  });

  test("a started sign-in shows its progress and keeps Connect disabled while it runs", async () => {
    const app = await openUnit("provider-o-auth-methods");
    expect(app.shows(id("connecting", "pending-connecting"))).toBe(true);
    expect(app.count(id("connecting", "pending-connect"))).toBe(0);
    expect(app.shows(id("external", "external-connecting"))).toBe(true);
    expect(app.accessibility(id("external", "external-connect"))?.disabled).toBe(true);
    expect(probeCount(app, "provider-o-auth-methods-connecting:active:true")).toBe(1);
  });

  test("a browser sign-in shows the device code, the link and a field for the redirect address", async () => {
    const app = await openUnit("provider-o-auth-methods");
    expect(app.shows(id("waiting", "auto-waiting-device-code-input"))).toBe(true);
    expect(app.accessibility(id("waiting", "auto-waiting-instructions"))?.name).toBe("Enter code ABCD-1234 at auth.example.com/device");
    expect(app.accessibility(id("waiting", "auto-waiting-copy-code"))?.name).toBe("Copy code");
    expect(app.accessibility(id("waiting", "auto-waiting-open"))?.name).toBe("Open");
    expect(app.accessibility(id("waiting", "auto-redirect-complete"))?.disabled).toBe(true);
    await app.type(id("waiting", "auto-redirect-input"), "http://localhost:1455/callback?code=abc");
    await app.press(id("waiting", "auto-redirect-complete"));
    expect(probeCount(app, "provider-o-auth-methods-waiting:complete:http://localhost:1455/callback?code=abc")).toBe(1);
    await app.press(id("waiting", "auto-waiting-cancel"));
    expect(probeCount(app, "provider-o-auth-methods-waiting:cancel:att-auto")).toBe(1);
    expect(probeCount(app, "provider-o-auth-methods-waiting:cancelled")).toBe(1);
  });

  test("a code sign-in completes with the pasted code and then reports the connection", async () => {
    const app = await openUnit("provider-o-auth-methods");
    expect(app.accessibility(id("code", "code-code-complete"))?.disabled).toBe(true);
    await app.type(id("code", "code-code-input"), "  pasted-code  ");
    await app.press(id("code", "code-code-complete"));
    await app.waitUntil(() => probeCount(app, "provider-o-auth-methods-code:connected") === 1);
    expect(probeCount(app, "provider-o-auth-methods-code:complete:pasted-code")).toBe(1);
    expect(app.count(id("code", "code-awaiting-code"))).toBe(0);
  });

  test("a declined sign-in shows the provider's message and offers Try again and Cancel", async () => {
    const app = await openUnit("provider-o-auth-methods");
    await app.waitFor(id("failed", "fail-failed-message"));
    expect(app.accessibility(id("failed", "fail-failed-message"))?.name).toBe(FAILED_MESSAGE);
    expect(app.accessibility(id("failed", "fail-try-again"))?.name).toBe("Try again");
    expect(app.shows(id("failed", "fail-failed-cancel"))).toBe(true);
    await app.press(id("failed", "fail-try-again"));
    expect(probeCount(app, "provider-o-auth-methods-failed:connect:fail")).toBe(2);
  });
});
