import { expect, open, test } from "nsh/test";

test("offline permission clicks and shortcuts do not send a response, and reconnection does not replay them", async () => {
  const app = await open("./use-permission-response-app.tsx");
  await app.press("id:toggle-connection");
  await app.press("id:answer-newer");
  await app.press("id:shortcut-main");
  expect(app.storage().consumed).toBe("false");
  expect(app.storage().request).toBeUndefined();
  await app.press("id:toggle-connection");
  expect(app.storage().request).toBeUndefined();
  await app.press("id:shortcut-main");
  await app.waitUntil(() => app.storage().response === "once");
  expect(app.storage().consumed).toBe("true");
  expect(app.storage().request).toBe('{"sessionID":"main-session","permissionID":"newer","response":"once"}');
});

test("a shortcut in the pinned column cannot answer a permission in the main column", async () => {
  const app = await open("./use-permission-response-app.tsx");
  await app.press("id:shortcut-pinned");
  await app.waitUntil(() => app.storage().response === "once");
  expect(app.storage().request).toBe('{"sessionID":"pinned-session","permissionID":"pinned","response":"once"}');
});
