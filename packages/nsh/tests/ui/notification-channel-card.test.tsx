import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { notificationChannelCardStates } from "../../src/ui/notification-channel-card.states";
import reactDark from "../../units/notification-channel-card/react.dark.layout.json";
import reactLight from "../../units/notification-channel-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...notificationChannelCardStates];
const card = (key: string) => `notification-channel-card-${key}`;
const field = (key: string, part: string, label: string) => `id:${card(key)}-${part} >> label:${label}`;

const opened = async (key: string) => {
  const app = await openUnit("notification-channel-card");
  await app.press(`id:${card(key)}-trigger`);
  await app.waitFor(`id:${card(key)}-connect`);
  return app;
};

describe("NotificationChannelCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("notification-channel-card", { colorScheme: scheme });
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
    const app = await openUnit("notification-channel-card");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the closed card names the channel and its status", async () => {
    const app = await openUnit("notification-channel-card");
    const texts = app.texts();
    expect(texts).toContain("Slack");
    expect(texts).toContain("Not connected");
    expect(texts).toContain("Dev Team");
    expect(texts).toContain("Account needs attention");
    expect(app.shows(`id:${card("fixed")}-connect`)).toBe(false);
  });

  test("names the channel, links to its token page and names the scopes the token needs", async () => {
    const app = await opened("fixed");
    expect(app.texts().join("")).toContain("The token needs: chat:write");
    await app.press(`id:${card("fixed")}-create-token`);
    expect(probeCount(app, `${card("fixed")}:open:https://slack.com/apps`)).toBe(1);
  });

  test("a user-typed server gets its token link once the address is one", async () => {
    const app = await opened("user-instance");
    expect(app.shows(`id:${card("user-instance")}-create-token`)).toBe(false);
    await app.type(field("user-instance", "instance", "Homeserver"), "https://matrix.example.org");
    await app.waitFor(`id:${card("user-instance")}-create-token`);
    await app.press(`id:${card("user-instance")}-create-token`);
    expect(probeCount(app, `${card("user-instance")}:open:https://matrix.example.org/_matrix/tokens`)).toBe(1);
  });

  test("shows the account it is connected as, and a written-off account says what to do", async () => {
    const app = await opened("invalid");
    expect(app.texts()).toContain("Dev Team on https://matrix.example.org");
    expect(app.texts()).toContain("Matrix refused the account's token. Connect again with a new one.");
    expect(app.accessibility(`id:${card("invalid")}-connect`)?.name).toBe("Connect again");
    expect(app.shows(`id:${card("invalid")}-disconnect`)).toBe(true);
    const moved = await opened("moved");
    expect(moved.texts()).toContain("Slack now delivers through a different server than the one this account was connected on. Connect again.");
  });

  test("Connect sends the token once with the username a channel needs, then refreshes", async () => {
    const app = await opened("username");
    await app.type(field("username", "username", "Username"), "dev");
    await app.type(field("username", "token", "API token"), "secret");
    await app.press(`id:${card("username")}-connect`);
    await app.waitUntil(() => probeCount(app, `${card("username")}:changed`) === 1);
    expect(probeCount(app, `${card("username")}:connect:ext-jira-bridge:secret:dev:`)).toBe(1);
    expect(app.value(field("username", "token", "API token"))).toBe("");
  });

  test("Connect without a token sends nothing", async () => {
    const app = await opened("fixed");
    await app.press(`id:${card("fixed")}-connect`);
    expect(probeCount(app, `${card("fixed")}:changed`)).toBe(0);
    expect(app.texts().join("\n")).not.toContain("ext-slack-bridge");
  });

  test("a refused token keeps the card as it was", async () => {
    const app = await opened("fixed");
    await app.type(field("fixed", "token", "API token"), "refused");
    await app.press(`id:${card("fixed")}-connect`);
    expect(probeCount(app, `${card("fixed")}:connect:ext-slack-bridge:refused::`)).toBe(1);
    expect(probeCount(app, `${card("fixed")}:changed`)).toBe(0);
    expect(app.value(field("fixed", "token", "API token"))).toBe("refused");
  });

  test("Disconnect removes the account once and refreshes", async () => {
    const app = await opened("connected");
    await app.press(`id:${card("connected")}-disconnect`);
    await app.waitUntil(() => probeCount(app, `${card("connected")}:changed`) === 1);
    expect(probeCount(app, `${card("connected")}:disconnect:ext-slack-bridge`)).toBe(1);
  });
});
