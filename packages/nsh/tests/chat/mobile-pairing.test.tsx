import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const HUB = "http://192.168.1.10:3000";
const LINK = `openchamber://connect?v=3&i=pairing-fixture&s=fixture-secret&l=${encodeURIComponent(HUB)}`;

test("a pairing link pasted on the phone's first screen is redeemed once and its token stays off the screen", async () => {
  const connected: unknown[][] = [];
  const app = await open("../../App.tsx", {
    platform: "ios",
    modules: { "openchamber-native": { "Data.connect": (...args: unknown[]) => { connected.push(args); } } },
    network: {
      [`${HUB}/health`]: { body: {} },
      [`POST ${HUB}/api/client-auth/pairing/redeem`]: { body: { clientToken: "test-pairing-token" } },
    },
  });
  await app.press(`text:${t("mobile.connect.manual.toggle")}`);
  await app.waitFor(`label:${t("mobile.connect.url.label")}`);
  await app.paste(`label:${t("mobile.connect.url.label")}`, { text: LINK });
  const paired = () => connected.filter(([server]) => server === HUB);
  await app.waitUntil(() => paired().length > 0);
  expect(paired()).toEqual([[HUB, null, "test-pairing-token"]]);
  const requests = app.requests();
  expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
    `GET ${HUB}/health`,
    `POST ${HUB}/api/client-auth/pairing/redeem`,
  ]);
  expect(JSON.parse(requests[1]?.body ?? "{}")).toMatchObject({ pairingId: "pairing-fixture", secret: "fixture-secret", clientKind: "mobile" });
  await app.waitFor("text:192.168.1.10:3000");
  expect(app.texts().join(" ")).not.toContain("test-pairing-token");
  expect(JSON.stringify(app.storage())).not.toContain("test-pairing-token");
});
