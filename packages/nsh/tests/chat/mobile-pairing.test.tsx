import { expect, open, test } from "nsh/test";

const HUB = "http://192.168.1.10:3000";
const LINK = `openchamber://connect?v=3&i=pairing-fixture&s=fixture-secret&l=${encodeURIComponent(HUB)}`;
const FIXTURES = { params: { fixtures: "tests/fixtures/transcript-small" } };

test("a phone opened by a pairing link authenticates its session reads", async () => {
  const app = await open("../../App.tsx", {
    platform: "ios",
    host: FIXTURES,
    urlScheme: LINK,
    network: {
      [`${HUB}/health`]: { body: {} },
      [`POST ${HUB}/api/client-auth/pairing/redeem`]: { body: { clientToken: "test-pairing-token" } },
      [`${HUB}/auth/session`]: { body: { authenticated: true } },
      [`${HUB}/api/session`]: { body: [] },
    },
  });

  await app.waitUntil(() => app.texts().some((text) => text.includes("sessions=0")));
  const requests = app.requests();
  expect(requests.map((request) => request.url)).toEqual([
    `${HUB}/health`,
    `${HUB}/api/client-auth/pairing/redeem`,
    `${HUB}/auth/session`,
    `${HUB}/api/session`,
  ]);
  expect(requests.slice(2).map((request) => request.headers.authorization)).toEqual([
    "Bearer test-pairing-token",
    "Bearer test-pairing-token",
  ]);
  expect(app.texts().some((text) => text.includes("test-pairing-token"))).toBe(false);
});
