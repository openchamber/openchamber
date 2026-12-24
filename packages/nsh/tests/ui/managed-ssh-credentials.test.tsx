import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { managedSshCredentialsStates } from "../../src/ui/managed-ssh-credentials.states";
import reactDark from "../../units/managed-ssh-credentials/react.dark.layout.json";
import reactLight from "../../units/managed-ssh-credentials/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...managedSshCredentialsStates];
const UNSELECTED = "managed-ssh-credentials-unselected";
const CANDIDATE_FINGERPRINT = `SHA256:${"b".repeat(43)}`;
const READY_ID = "ocgit:v1:ssh:a2V5X29uZQ";
const UNREADABLE_ID = "ocgit:v1:ssh:dW5yZWFkYWJsZQ";
const IMPORT_CALL = `import:ssh_candidate_one:${CANDIDATE_FINGERPRINT}`;

const PASSPHRASE = `id:${UNSELECTED}-passphrase >> label:Key passphrase (optional)`;

const statusOf = (app: Awaited<ReturnType<typeof openUnit>>, id: string) => app.accessibility(`id:${id}-status`)?.name ?? "";

describe("ManagedSshCredentials", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("managed-ssh-credentials", { colorScheme: scheme });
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
    const app = await openUnit("managed-ssh-credentials");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("mount reads the saved keys once and never the host's ~/.ssh", async () => {
    const app = await openUnit("managed-ssh-credentials");
    for (const { id, replies, props } of states) {
      expect({ id, inventory: probeCount(app, `${id}:inventory`) }).toEqual({ id, inventory: replies && !props.disabled ? 1 : 0 });
      expect({ id, discover: probeCount(app, `${id}:discover:`) }).toEqual({ id, discover: 0 });
    }
  });

  test("the status line says what the inventory read found", async () => {
    const app = await openUnit("managed-ssh-credentials");
    expect(statusOf(app, "managed-ssh-credentials-loading")).toBe("Loading repository transport…");
    expect(statusOf(app, "managed-ssh-credentials-empty")).toBe("No SSH keys added yet.");
    expect(statusOf(app, "managed-ssh-credentials-error")).toBe("Something went wrong with SSH keys. Try again.");
    expect(statusOf(app, "managed-ssh-credentials-unsupported")).toBe("Managed SSH key setup is unavailable here. Configure SSH on the host machine.");
    expect(statusOf(app, "managed-ssh-credentials-no-api")).toBe("Managed SSH key setup is unavailable here. Configure SSH on the host machine.");
    expect(statusOf(app, "managed-ssh-credentials-truncated")).toBe("~/.ssh has too many files, so some weren't checked.");
    expect(statusOf(app, "managed-ssh-credentials-discovered-empty")).toBe("No keys found in ~/.ssh.");
    expect(statusOf(app, "managed-ssh-credentials-rejected")).toBe("Too many keys added. Remove one you don't use first.");
    expect(statusOf(app, "managed-ssh-credentials-rejected-expired")).toBe("This list is out of date. Look for keys again.");
    expect(statusOf(app, "managed-ssh-credentials-rejected-changed")).toBe("The key changed after it was found. Look for keys again.");
    expect(statusOf(app, "managed-ssh-credentials-rejected-mismatch")).toBe("That fingerprint doesn't match the key. Look for keys again.");
    expect(statusOf(app, "managed-ssh-credentials-rejected-unavailable")).toBe("This key is no longer there. Look for keys again.");
    expect(statusOf(app, "managed-ssh-credentials-imported")).toBe("Key added.");
    expect(statusOf(app, "managed-ssh-credentials-ready")).toBe("");
    expect(app.accessibility("id:managed-ssh-credentials-error-status")?.role).toBe("alert");
    expect(app.accessibility("id:managed-ssh-credentials-rejected-status")?.role).toBe("alert");
    expect(app.accessibility("id:managed-ssh-credentials-empty-status")?.role ?? null).toBeNull();
  });

  test("the picker waits for the saved keys, and a failed read offers Show keys", async () => {
    const app = await openUnit("managed-ssh-credentials");
    expect(app.enabled("id:managed-ssh-credentials-loading-picker")).toBe(false);
    expect(app.enabled("id:managed-ssh-credentials-error-picker")).toBe(false);
    expect(app.enabled("id:managed-ssh-credentials-ready-picker")).toBe(true);
    expect(app.shows("id:managed-ssh-credentials-ready-load")).toBe(false);
    expect(app.shows("id:managed-ssh-credentials-error-load")).toBe(true);
    expect(app.accessibility("id:managed-ssh-credentials-error-load")?.name).toBe("Show keys");
    await app.press("id:managed-ssh-credentials-error-load");
    expect(probeCount(app, "managed-ssh-credentials-error:inventory")).toBe(2);
    await app.waitUntil(() => app.enabled("id:managed-ssh-credentials-error-picker"));
    expect(app.shows("id:managed-ssh-credentials-error-load")).toBe(false);
    expect(statusOf(app, "managed-ssh-credentials-error")).toBe("");
  });

  test("choosing a ready key reports its id, and a key that cannot be used cannot be chosen", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.press(`id:${UNSELECTED}-picker`);
    await expect(app.press(`id:${UNSELECTED}-picker-item-${UNREADABLE_ID}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.press(`id:${UNSELECTED}-picker-item-${READY_ID}`);
    expect(probeCount(app, `${UNSELECTED}:select:${READY_ID}`)).toBe(1);
    expect(probeCount(app, `${UNSELECTED}:select:${UNREADABLE_ID}`)).toBe(0);
    expect(app.texts()).toContain(`SSH · SHA256:${"a".repeat(43)}`);
  });

  test("each saved key that cannot be used says why in the picker", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.press("id:managed-ssh-credentials-long-picker");
    const texts = app.texts();
    expect(texts).toContain(`deploy · SHA256:${"c".repeat(43)} · Can't read this key. Fix it on the machine or use the System identity.`);
    expect(texts).toContain(`work laptop key for the infrastructure repositories · SHA256:${"d".repeat(43)} · This key changed since it was added. Add it again or use the System identity.`);
    expect(texts).toContain(`backup · SHA256:${"g".repeat(43)} · Cannot verify this key. Check its passphrase and find keys again.`);
  });

  test("a saved selection the inventory cannot use is cleared once", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.waitUntil(() => probeCount(app, "managed-ssh-credentials-stale-selection:select:") === 1);
    expect(probeCount(app, "managed-ssh-credentials-long:select:")).toBe(0);
  });

  test("a rejected import says why, keeps the found keys and allows a fresh discovery", async () => {
    const app = await openUnit("managed-ssh-credentials");
    const id = "managed-ssh-credentials-import-rejected";
    await app.press(`id:${id}-discover`);
    await app.waitFor(`id:${id}-candidate-0-confirm`);
    await app.press(`id:${id}-candidate-0-confirm`);
    await app.press(`id:${id}-candidate-0-import`);
    expect(probeCount(app, `${id}:${IMPORT_CALL}:`)).toBe(1);
    await app.waitUntil(() => statusOf(app, id) === "The key changed after it was found. Look for keys again.");
    expect(app.accessibility(`id:${id}-status`)?.role).toBe("alert");
    expect(probeCount(app, `${id}:select:`)).toBe(0);
    expect(app.accessibility(`id:${id}-candidate-0-confirm`)?.pressed).toBe("false");
    expect(app.enabled(`id:${id}-candidate-0-import`)).toBe(false);
    await app.press(`id:${id}-discover`);
    expect(probeCount(app, `${id}:discover:`)).toBe(2);
  });

  test("Tab from the passphrase reaches the picker and then Find keys, and Return presses it", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.type(PASSPHRASE, "k");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${UNSELECTED}:discover:k`)).toBe(1);
  });

  test("unchecking the fingerprint locks Add key again", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.press(`id:${UNSELECTED}-discover`);
    await app.waitFor(`id:${UNSELECTED}-candidate-0-confirm`);
    await app.press(`id:${UNSELECTED}-candidate-0-confirm`);
    expect(app.enabled(`id:${UNSELECTED}-candidate-0-import`)).toBe(true);
    await app.press(`id:${UNSELECTED}-candidate-0-confirm`);
    expect(app.accessibility(`id:${UNSELECTED}-candidate-0-confirm`)?.pressed).toBe("false");
    expect(app.enabled(`id:${UNSELECTED}-candidate-0-import`)).toBe(false);
  });

  test("a saved key the inventory still has stays selected, the identity's key otherwise is cleared", async () => {
    const app = await openUnit("managed-ssh-credentials");
    expect(probeCount(app, "managed-ssh-credentials-ready:select:")).toBe(0);
    expect(app.texts()).toContain(`SSH · SHA256:${"a".repeat(43)}`);
  });

  test("discovery sends no passphrase when none was typed, and import needs the fingerprint confirmed", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.press(`id:${UNSELECTED}-discover`);
    expect(probeCount(app, `${UNSELECTED}:discover:`)).toBe(1);
    await app.waitFor(`id:${UNSELECTED}-candidate-0-confirm`);
    expect(app.enabled(`id:${UNSELECTED}-candidate-0-import`)).toBe(false);
    await expect(app.press(`id:${UNSELECTED}-candidate-0-import`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.accessibility(`id:${UNSELECTED}-candidate-0-confirm`)?.name).toBe(`This is my key: ${CANDIDATE_FINGERPRINT}`);
    expect(app.accessibility(`id:${UNSELECTED}-candidate-0-confirm`)?.pressed).toBe("false");
    await app.press(`id:${UNSELECTED}-candidate-0-confirm`);
    expect(app.accessibility(`id:${UNSELECTED}-candidate-0-confirm`)?.pressed).toBe("true");
    expect(app.enabled(`id:${UNSELECTED}-candidate-0-import`)).toBe(true);
    await app.press(`id:${UNSELECTED}-candidate-0-import`);
    expect(probeCount(app, `${UNSELECTED}:${IMPORT_CALL}:`)).toBe(1);
    await app.waitUntil(() => statusOf(app, UNSELECTED) === "Key added.");
    expect(probeCount(app, `${UNSELECTED}:select:ocgit:v1:ssh:aW1wb3J0ZWQ`)).toBe(1);
    expect(app.shows(`id:${UNSELECTED}-candidate-0-import`)).toBe(false);
  });

  test("the typed passphrase goes with discovery and import, is cleared after import, and typing drops the found keys", async () => {
    const app = await openUnit("managed-ssh-credentials");
    await app.type(PASSPHRASE, "first secret");
    await app.press(`id:${UNSELECTED}-discover`);
    expect(probeCount(app, `${UNSELECTED}:discover:first secret`)).toBe(1);
    await app.waitFor(`id:${UNSELECTED}-candidate-0-confirm`);
    await app.press(`id:${UNSELECTED}-candidate-0-confirm`);
    await app.type(PASSPHRASE, "!");
    expect(app.shows(`id:${UNSELECTED}-candidate-0-confirm`)).toBe(false);
    await app.press(`id:${UNSELECTED}-discover`);
    expect(probeCount(app, `${UNSELECTED}:discover:first secret!`)).toBe(1);
    await app.waitFor(`id:${UNSELECTED}-candidate-0-confirm`);
    expect(app.accessibility(`id:${UNSELECTED}-candidate-0-confirm`)?.pressed).toBe("false");
    await app.press(`id:${UNSELECTED}-candidate-0-confirm`);
    await app.press(`id:${UNSELECTED}-candidate-0-import`);
    expect(probeCount(app, `${UNSELECTED}:${IMPORT_CALL}:first secret!`)).toBe(1);
    await app.waitUntil(() => app.value(PASSPHRASE) === "");
  });

  test("a disabled editor takes no presses and reads nothing more", async () => {
    const app = await openUnit("managed-ssh-credentials");
    const id = "managed-ssh-credentials-disabled";
    expect(app.enabled(`id:${id}-discover`)).toBe(false);
    expect(app.enabled(`id:${id}-picker`)).toBe(false);
    expect(app.enabled(`id:${id}-passphrase >> label:Key passphrase (optional)`)).toBe(false);
    await expect(app.press(`id:${id}-discover`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id}:inventory`)).toBe(0);
  });

  test("without the managed SSH API every control is off", async () => {
    const app = await openUnit("managed-ssh-credentials");
    const id = "managed-ssh-credentials-no-api";
    expect(app.enabled(`id:${id}-discover`)).toBe(false);
    expect(app.enabled(`id:${id}-load`)).toBe(false);
    expect(app.enabled(`id:${id}-passphrase >> label:Key passphrase (optional)`)).toBe(false);
  });

  test("an unreadable candidate is a line with its reason, not an import", async () => {
    const app = await openUnit("managed-ssh-credentials");
    expect(app.texts()).toContain("id_rsa · Other users on this machine can read this key. Run chmod 600 on it first.");
    expect(app.shows("id:managed-ssh-credentials-discovered-candidate-1-import")).toBe(false);
    expect(app.texts()).toContain("id_dsa · Can't read this key. Fix it on the machine or use the System identity.");
    expect(app.texts()).toContain("id_ed25519_encrypted · Cannot verify this key. Check its passphrase and find keys again.");
    expect(app.count("id:managed-ssh-credentials-unavailable-candidates-candidate-0-confirm")).toBe(0);
  });

  test("every control is named", async () => {
    const app = await openUnit("managed-ssh-credentials");
    const id = "managed-ssh-credentials-discovered";
    expect(app.accessibility(`id:${id}-discover`)).toMatchObject({ role: "button", name: "Find keys in ~/.ssh" });
    expect(app.accessibility(`id:${id}-candidate-0-import`)).toMatchObject({ role: "button", name: "Add key" });
    expect(app.accessibility(`id:${id}-candidate-0-confirm`)?.role).toBe("button");
    expect(app.accessibility(`id:${id}-picker`)?.name).toContain("SSH keys");
  });
});
