import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "provider-sign-in-owner";
const CANCELLED_IN_A = "cancel:/a:provider/a:attempt/a";
const CANCELLED_IN_B = "cancel:/b:provider/b:attempt/a";

describe("a sign-in belongs to the folder and account it was started for", () => {
  test("leaving for another folder cancels the waiting sign-in where it was started", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:sign-in-browser-connect");
    await app.waitFor("id:sign-in-browser-waiting-instructions");
    await app.press("id:switch");
    await app.waitUntil(() => probeCount(app, CANCELLED_IN_A) + probeCount(app, CANCELLED_IN_B) > 0);
    expect(probeCount(app, CANCELLED_IN_A)).toBe(1);
    expect(probeCount(app, CANCELLED_IN_B)).toBe(0);
  });
  test("a sign-in answered after leaving the folder is cancelled where it was started", async () => {
    const app = await openUnit(UNIT, {}, { answer: "late" });
    await app.press("id:sign-in-browser-connect");
    await app.waitUntil(() => probeCount(app, "connect:/a") === 1);
    await app.press("id:switch");
    await app.waitFor("id:sign-in-browser-connect");
    await app.press("id:answer");
    await app.waitUntil(() => probeCount(app, CANCELLED_IN_A) + probeCount(app, CANCELLED_IN_B) > 0);
    expect(probeCount(app, CANCELLED_IN_A)).toBe(1);
    expect(probeCount(app, CANCELLED_IN_B)).toBe(0);
  });
  test("signing in again to another account restores the account active at the start", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:cards-oauth-accounts-cred_old-sign-in-again");
    await app.waitUntil(() => probeCount(app, "replaced:cred_old:cred_active") + probeCount(app, "replaced:cred_old:cred_new") > 0);
    expect(probeCount(app, "replaced:cred_old:cred_active")).toBe(1);
  });
});
