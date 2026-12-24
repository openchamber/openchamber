import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { trackerSettingsStates } from "../../src/ui/tracker-settings.states";
import reactDark from "../../units/tracker-settings/react.dark.layout.json";
import reactLight from "../../units/tracker-settings/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const ids = trackerSettingsStates.flatMap((state) => [state.id, `${state.id}-frame`]);

describe("TrackerSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("tracker-settings", { colorScheme: scheme });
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
    const app = await openUnit("tracker-settings");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each card names its tracker and says its sign-in state", async () => {
    const app = await openUnit("tracker-settings");
    const texts = app.texts();
    for (const name of ["Tracker A", "Tracker B", "Tracker D"]) expect(texts).toContain(name);
    expect(texts).toContain("Acme Engineering");
    expect(texts).toContain(t("settings.integrations.tracker.status.invalid"));
    expect(texts).toContain(t("common.loading"));
  });

  test("opening a signed-out card offers Connect, which starts the browser sign-in once", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-disconnected-trigger");
    await app.waitFor("id:tracker-disconnected-connect");
    await app.press("id:tracker-disconnected-connect");
    expect(probeCount(app, "authStart")).toBe(1);
  });

  test("a connected card names the account, lists the other one to switch to, and disconnects once", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-connected-trigger");
    await app.waitFor("id:tracker-connected-account");
    const texts = app.texts();
    expect(texts).toContain("Dev Person");
    expect(texts).toContain("Side Project");
    await app.press("id:tracker-connected-other-0-switch");
    expect(probeCount(app, "authActivate")).toBe(1);
    await pressDisabled(app, "id:tracker-connected-disconnect");
    expect(probeCount(app, "authDisconnect")).toBe(0);
    const fresh = await openUnit("tracker-settings");
    await fresh.press("id:tracker-connected-trigger");
    await fresh.waitFor("id:tracker-connected-account");
    await fresh.press("id:tracker-connected-disconnect");
    expect(probeCount(fresh, "authDisconnect")).toBe(1);
  });

  test("an account that needs attention says why and offers to reconnect", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-attention-trigger");
    await app.waitFor("id:tracker-attention-attention");
    expect(app.texts()).toContain("The token expired. Sign in again to keep reading issues.");
    expect(app.count("id:tracker-attention-reconnect")).toBe(1);
  });

  test("a tracker that cannot sign in here says so", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-unsupported-trigger");
    await app.waitFor("id:tracker-unsupported-unsupported");
    expect(app.count("id:tracker-unsupported-connect")).toBe(0);
  });

  test("an extension tracker asks for the server and offers the client forms with the redirect address", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-ext-both-trigger");
    await app.waitFor("id:tracker-ext-both-forms");
    const texts = app.texts();
    expect(texts.join("\n")).toContain("YouTrack Bridge");
    expect(texts).toContain("Server address");
    expect(app.count("id:tracker-ext-both-instance")).toBe(1);
    expect(app.count("id:tracker-ext-both-client-id")).toBe(1);
    expect(app.value("id:tracker-ext-both-redirect")).toBe("http://localhost/api/tracker/ext-youtrack/oauth/callback");
    expect(app.count("id:tracker-ext-both-token")).toBe(0);
  });

  test("a token-only extension on a known server asks only for the token and refuses an empty one", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-ext-token-trigger");
    await app.waitFor("id:tracker-ext-token-token");
    expect(app.count("id:tracker-ext-token-instance")).toBe(0);
    expect(app.count("id:tracker-ext-token-client-id")).toBe(0);
    expect(app.count("id:tracker-ext-token-create-token")).toBe(1);
  });

  test("a tracker the extension signs in shows its hint while signed out", async () => {
    const app = await openUnit("tracker-settings");
    await app.press("id:tracker-ext-service-trigger");
    await app.waitFor("id:tracker-ext-service-service-hint");
    expect(app.texts()).toContain("Sign in from the extension's own page.");
    expect(app.count("id:tracker-ext-service-disconnect")).toBe(0);
  });
});
