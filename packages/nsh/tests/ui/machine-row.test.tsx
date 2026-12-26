import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { machineRowStates } from "../../src/ui/machine-row.states";
import reactDark from "../../units/machine-row/react.dark.layout.json";
import reactLight from "../../units/machine-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...machineRowStates];
const PARTS = ["name", "reach", "satellite", "details", "actions", "notice", "pair-again", "check-again", "slots-meter", "checkout-proj_app", "project-docs", "project-site"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("MachineRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("machine-row", { colorScheme: scheme });
      for (const id of ids) {
        // React's fixture leaves the Retry button without an id.
        if (id === "machine-row-account-refused-check-again") continue;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        // React's fixture gives the account line the id of the notice.
        if (id.endsWith("-notice") && /^machine-row-(?:account|not-in-account)/.test(id)) continue;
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
    const app = await openUnit("machine-row");
    const pieces = [...new Set(app.texts())].filter(Boolean).sort((a, b) => b.length - a.length);
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      const row = states.map(({ id }) => id).filter((id) => node.testID === id || node.testID?.startsWith(`${id}-`)).sort((a, b) => b.length - a.length)[0];
      let rest = node.text;
      while (rest) {
        const piece = pieces.find((text) => rest.startsWith(text) && app.count(`id:${row} >> text:${text}`) > 0);
        if (!piece) break;
        rest = rest.slice(piece.length);
      }
      expect({ id: node.testID, missing: rest }).toEqual({ id: node.testID, missing: "" });
    }
  });

  test("an online machine shows its route words, its idle slots and its kept projects", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-base >> text:Over SSH · 2.9.0")).toBe(1);
    expect(app.count("id:machine-row-base >> text:Idle · up to 4 agents")).toBe(1);
    expect(app.count("id:machine-row-base-project-site")).toBe(1);
    expect(app.count("id:machine-row-base-project-app")).toBe(0);
    expect(app.accessibility("id:machine-row-base-reach")?.name).toBe("Online");
  });

  test("an offline machine says so and checks again once per press", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-offline-notice")).toBe(1);
    expect(app.count("id:machine-row-offline-pair-again")).toBe(0);
    await app.press("id:machine-row-offline-check-again");
    await app.waitUntil(() => probeCount(app, "machine-row-offline:retry:0123456789ab") === 1);
    expect(probeCount(app, "machine-row-offline:onChange:0123456789ab")).toBe(1);
  });

  test("a revoked pairing offers to pair again, an account machine offers a retry instead", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-revoked-notice")).toBe(1);
    expect(app.count("id:machine-row-revoked-check-again")).toBe(0);
    await app.press("id:machine-row-revoked-pair-again");
    expect(probeCount(app, "machine-row-revoked:onPairAgain")).toBe(1);
    expect(app.count("id:machine-row-account-refused-pair-again")).toBe(0);
    expect(app.count("id:machine-row-account-refused-notice")).toBe(1);
    await app.press("id:machine-row-account-refused-check-again");
    await app.waitUntil(() => probeCount(app, "machine-row-account-refused:retry:0123456789ab") === 1);
  });

  test("a machine whose access was revoked shows the window's status and the revocation", async () => {
    const app = await openUnit("machine-row");
    expect(app.accessibility("id:machine-row-access-revoked-reach")?.name).toBe("Connected");
    expect(app.count("id:machine-row-access-revoked-notice")).toBe(1);
    expect(app.count("id:machine-row-access-revoked-check-again")).toBe(0);
  });

  test("the account line offers setup only for a machine outside the account", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-not-in-account >> text:Not in your account")).toBe(1);
    await app.press("id:machine-row-not-in-account >> text:Add to your account");
    expect(probeCount(app, "machine-row-not-in-account:onSetUpAccount")).toBe(1);
    expect(app.count("id:machine-row-in-account >> text:Not in your account")).toBe(0);
  });

  test("the actions button is named for the machine and opens the menu", async () => {
    const app = await openUnit("machine-row");
    const node = app.accessibility("id:machine-row-base-actions");
    expect(node?.role).toBe("button");
    expect(node?.name).toBe("Actions for Workshop");
    await app.press("id:machine-row-base-actions");
    await app.waitFor("id:machine-row-base-rename");
    expect(app.count("id:machine-row-base-remove")).toBe(1);
  });

  test("renaming saves the trimmed name once and closes the dialog", async () => {
    const app = await openUnit("machine-row");
    await app.press("id:machine-row-base-actions");
    await app.press("id:machine-row-base-rename");
    await app.waitFor("id:machine-row-base-name-input");
    await app.clear("id:machine-row-base-name-input");
    expect(app.enabled("id:machine-row-base-submit")).toBe(false);
    await app.type("id:machine-row-base-name-input", "  Garage  ");
    await app.press("id:machine-row-base-submit");
    await app.waitUntil(() => probeCount(app, "machine-row-base:update:0123456789ab:name") === 1);
    await app.waitUntil(() => app.count("id:machine-row-base-dialog") === 0);
    expect(probeCount(app, "machine-row-base:onChange:0123456789ab")).toBe(1);
  });

  test("removing asks first, and cancelling removes nothing", async () => {
    const app = await openUnit("machine-row");
    await app.press("id:machine-row-base-actions");
    await app.press("id:machine-row-base-remove");
    await app.waitFor("id:machine-row-base-cancel");
    await app.press("id:machine-row-base-cancel");
    expect(probeCount(app, "machine-row-base:remove:0123456789ab")).toBe(0);
    await app.press("id:machine-row-base-actions");
    await app.press("id:machine-row-base-remove");
    await app.press("id:machine-row-base-submit");
    await app.waitUntil(() => probeCount(app, "machine-row-base:remove:0123456789ab") === 1);
  });

  test("a saved window without a machine shows its addresses and its default mark", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-window >> text:relay://server-test · https://workshop.example:3000")).toBe(1);
    expect(app.count("id:machine-row-window >> text:Default")).toBe(1);
    expect(app.count("id:machine-row-window-notice")).toBe(0);
  });

  test("a checkout of a local project is a chip that reveals it, and its other projects stay plain", async () => {
    const app = await openUnit("machine-row");
    const id = "machine-row-checkout";
    expect(app.accessibility(`id:${id}-checkout-proj_app`)).toMatchObject({ role: "button", name: "app" });
    expect(app.count(`id:${id}-project-app`)).toBe(0);
    expect(app.count(`id:${id}-project-docs`)).toBe(1);
    expect(app.accessibility(`id:${id}-project-docs`)?.role ?? null).toBeNull();
    await app.press(`id:${id}-checkout-proj_app`);
    expect(probeCount(app, `${id}:reveal:proj_app`)).toBe(1);
  });

  test("the menu opens the checkout on the machine, or offers to add the only local project", async () => {
    const app = await openUnit("machine-row");
    await app.press("id:machine-row-checkout-actions");
    await app.press("role:menuitem[Open on Studio]");
    expect(probeCount(app, "machine-row-checkout:reveal:proj_app")).toBe(1);
    await app.press("id:machine-row-busy-actions");
    await app.press("role:menuitem[Add a project to Workshop]");
    expect(probeCount(app, "machine-row-busy:addProject:0123456789ab")).toBe(1);
  });

  test("an ssh failure shows its text and the raw diagnostic", async () => {
    const app = await openUnit("machine-row");
    expect(app.count("id:machine-row-ssh-failed >> text:Permission denied (publickey)")).toBe(1);
  });
});
