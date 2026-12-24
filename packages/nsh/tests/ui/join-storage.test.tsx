import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { JOIN_STORAGE_KIT } from "../../harness/fixtures/join-storage";
import { joinStorageJoinStorageStates, joinStorageStates } from "../../src/ui/join-storage.states";
import reactDark from "../../units/join-storage/react.dark.layout.json";
import reactLight from "../../units/join-storage/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const UNIT = "join-storage";
const states = [...joinStorageStates, ...joinStorageJoinStorageStates];

describe("EnrolmentCodePanel and JoinStorage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("groups the match code and the check code after three digits", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("731 942");
    expect(texts.some((text) => text.includes("482 913"))).toBe(true);
  });

  test("a confirmed match hides its button, and busy disables the panel's buttons", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:join-storage-code-match-confirmed-match-seen")).toBe(0);
    expect(app.accessibility("id:join-storage-code-busy-match-seen")?.disabled).toBe(true);
    expect(app.accessibility("id:join-storage-code-busy-cancel")?.disabled).toBe(true);
    await pressDisabled(app, "id:join-storage-code-busy-match-seen");
    await pressDisabled(app, "id:join-storage-code-busy-cancel");
    expect(probeCount(app, "join-storage-code-busy:onMatchSeen")).toBe(0);
    expect(probeCount(app, "join-storage-code-busy:onCancel")).toBe(0);
  });

  test("the panel's buttons call their handlers once", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:join-storage-code-match-match-seen")?.role).toBe("button");
    await app.press("id:join-storage-code-match-match-seen");
    await app.press("id:join-storage-code-waiting-cancel");
    expect(probeCount(app, "join-storage-code-match:onMatchSeen")).toBe(1);
    expect(probeCount(app, "join-storage-code-waiting:onCancel")).toBe(1);
  });

  test("the typed code shows after asking for it", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:join-storage-code-waiting-code")).toBe(0);
    await app.press("id:join-storage-code-waiting-show-typed");
    await app.waitFor("id:join-storage-code-waiting-code");
    expect(app.texts()).toContain("K7Q2M9XWRT");
    expect(app.count("id:join-storage-code-waiting-show-typed")).toBe(0);
  });

  test("the QR image is named for screen readers", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:join-storage-code-qr-qr")?.label).toBe("QR code to add this device");
  });

  test("join buttons call their handlers, and scanning shows only when it can", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:join-storage-base-scan")).toBe(0);
    await app.press("id:join-storage-base-with-code");
    await app.press("id:join-storage-can-scan-scan");
    expect(probeCount(app, "join-storage-base:onStartEnrolment")).toBe(1);
    expect(probeCount(app, "join-storage-can-scan:onScan")).toBe(1);
  });

  test("busy disables every join button", async () => {
    const app = await openUnit(UNIT);
    for (const name of ["with-code", "scan", "with-kit"]) {
      expect({ name, disabled: app.accessibility(`id:join-storage-busy-${name}`)?.disabled }).toEqual({ name, disabled: true });
      await pressDisabled(app, `id:join-storage-busy-${name}`);
    }
    expect(probeCount(app, "join-storage-busy:onStartEnrolment") + probeCount(app, "join-storage-busy:onScan")).toBe(0);
    expect(app.count("id:join-storage-busy-kit")).toBe(0);
  });

  test("the recovery kit toggles its field and restores a long enough kit, then clears it", async () => {
    const app = await openUnit(UNIT);
    const toggle = "id:join-storage-base-with-kit";
    expect(app.accessibility(toggle)?.pressed).toBe("false");
    await app.press(toggle);
    await app.waitFor("id:join-storage-base-kit");
    expect(app.accessibility(toggle)?.pressed).toBe("true");
    expect(app.accessibility("id:join-storage-base-restore")?.disabled).toBe(true);
    await app.type("id:join-storage-base-kit", "OCRK1-SHORT");
    await pressDisabled(app, "id:join-storage-base-restore");
    expect(probeCount(app, "join-storage-base:onRestore:OCRK1-SHORT")).toBe(0);
    await app.clear("id:join-storage-base-kit");
    await app.type("id:join-storage-base-kit", `  ${JOIN_STORAGE_KIT}  `);
    expect(app.accessibility("id:join-storage-base-restore")?.disabled).toBe(false);
    await app.press("id:join-storage-base-restore");
    await app.waitUntil(() => probeCount(app, `join-storage-base:onRestore:${JOIN_STORAGE_KIT}`) === 1);
    await app.waitUntil(() => app.accessibility("id:join-storage-base-restore")?.disabled === true);
    await app.press(toggle);
    await app.waitFor("id:join-storage-base-kit", { state: "gone" });
  });

  test("says why the last request ended, and nothing for a cancelled one", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("The request was declined on the other device.");
    expect(texts).toContain("The code expired before it was typed. Start again for a new one.");
    expect(texts).toContain("The code was typed wrong five times, so the request was cancelled.");
    expect(texts).toContain("The request is no longer waiting. Start again.");
    expect(app.layout("id:join-storage-cancelled-ended")?.height).toBe(app.layout("id:join-storage-base-ended")?.height);
  });
});
