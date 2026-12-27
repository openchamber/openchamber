import { expect, open, test } from "nsh/test";

test("typed text stays when the session expires and when it is back", async () => {
  const app = await open("./session-expired-app.tsx", { platform: "macos", width: 900, height: 700 });
  await app.waitFor("id:field");
  await app.type("id:field", "typed");
  await app.host.send("session", "expired");
  await app.waitFor("id:gate-login");
  expect(app.value("id:field")).toBe("typed");
  await app.host.send("session", "ok");
  await app.waitFor("id:gate-login", { state: "gone" });
  expect(app.value("id:field")).toBe("typed");
});
