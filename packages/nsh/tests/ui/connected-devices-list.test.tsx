import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { connectedDevicesListStates } from "../../src/ui/connected-devices-list.states";
import interactions from "../../units/connected-devices-list/interactions.json";
import reactDark from "../../units/connected-devices-list/react.dark.layout.json";
import reactLight from "../../units/connected-devices-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "connected-devices-list-base";
const PAIRED = `${BASE}-client-paired-revoke`;
const ACCOUNT = `${BASE}-client-account-revoke`;
const PHONE = `${BASE}-pending-phone-cancel`;
const PENDING = "connected-devices-list-pending";
const UNNAMED = `${PENDING}-pending-unnamed-cancel`;
const actions = [
  [PAIRED, `${BASE}:revoke:paired`],
  [ACCOUNT, `${BASE}:revoke:account`],
  [PHONE, `${BASE}:cancel:phone`],
  [UNNAMED, `${PENDING}:cancel:unnamed`],
] as const;

const invoked = new Map([
  ["connected-devices-list-revoke-by-press", PAIRED],
  ["connected-devices-list-revoke-by-enter", ACCOUNT],
  ["connected-devices-list-cancel-by-space", PHONE],
  ["connected-devices-list-cancel-by-press", UNNAMED],
]);

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("ConnectedDevicesList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("connected-devices-list", { colorScheme: scheme });
      for (const { id } of connectedDevicesListStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("connected-devices-list");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("names every action and omits unusable, expired, revoked, and exchanged access", async () => {
    const app = await openUnit("connected-devices-list");
    const revokeLabels = [
      [PAIRED, "laptop", "by pairing link"],
      [ACCOUNT, "laptop", "through your account"],
      ["connected-devices-list-methods-client-desktop-revoke", "This desktop", "this computer's desktop app · since 13:07"],
      ["connected-devices-list-methods-client-password-revoke", "Office browser", "with the password · since Feb 16, 2024"],
      ["connected-devices-list-methods-client-passkey-revoke", "Tablet", "with a passkey"],
      ["connected-devices-list-methods-client-open-revoke", "Guest browser", "without a password"],
      ["connected-devices-list-methods-client-unknown-revoke", "Old browser", "connection method unknown"],
      ["connected-devices-list-narrow-client-long-revoke", "Ordinateur portable de la salle de réunion principale", "through your account · since Feb 16, 2024"],
      ["connected-devices-list-rtl-client-desktop-auth-revoke", "\u2068حاسوب المكتب\u2069", "this computer's desktop app"],
    ];
    for (const [id, name, details] of revokeLabels) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: `Revoke ${name}'s access. ${details}`, disabled: false });
    }
    for (const id of [PHONE, UNNAMED, "connected-devices-list-rtl-pending-tablet-cancel"]) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    }
    expect(app.accessibility(`id:${BASE}`)?.role).toBe("list");
    expect(app.texts()).toContain("by pairing link");
    expect(app.texts()).toContain("through your account");
    expect(app.texts()).not.toContain("(hub)");
    for (const id of ["unusable", "expired", "revoked", "exchanged"]) {
      const button = `id:${BASE}-client-${id}-revoke`;
      expect(app.count(button)).toBe(0);
      await expect(app.press(button)).rejects.toThrow();
      expect(probeCount(app, `${BASE}:revoke:${id}`)).toBe(0);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("connected-devices-list");
      expect(app.shows(`id:${from}`)).toBe(true);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
      }
      for (const [button, name] of actions) {
        const pressed = button === invoked.get(id);
        expect(probeCount(app, name)).toBe(pressed ? 1 : 0);
        expect(app.shows(`id:${button}`)).toBe(!pressed);
      }
      if (id.endsWith("-hover") || id.endsWith("-focus")) {
        const highlighted = id.includes("cancel") ? PHONE : PAIRED;
        const react = reactLight.nodes.find(
          (node: ReferenceNode & { states?: { hover?: { background: string | null } } }) => node.testID === highlighted,
        );
        expectReactBox({ id: highlighted, hover: app.viewStyle(`id:${highlighted}`)?.backgroundColor ?? null }, {
          id: highlighted, hover: react?.states?.hover?.background,
        });
      }
    });
  }

  test("refreshing retains pending rows and their absence shows loading instead of empty", async () => {
    const app = await openUnit("connected-devices-list");
    expect(app.texts()).toContain("No devices have access yet.");
    expect(app.texts()).toContain("Loading access…");
    expect(app.texts()).toContain("Device name — e.g. My iPhone");
    await app.press(`id:${UNNAMED}`);
    expect(app.count(`id:${UNNAMED}`)).toBe(0);
    expect(app.count("id:connected-devices-list-pending")).toBe(1);
    expect(app.texts().filter((text) => text === "Loading access…")).toHaveLength(2);
  });
});
