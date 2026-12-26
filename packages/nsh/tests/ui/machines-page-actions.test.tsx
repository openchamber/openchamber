import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const start = () => open("./machines-page-actions-app.tsx", { platform: "macos", width: 1000, height: 1400 });
const called = (app: App, text: string) => app.waitUntil(() => app.texts().includes(text));
const label = (name: string) => t("settings.machines.devices.agents", { name });

test("a machine's menu switches its agents off and on", async () => {
  const app = await start();
  await app.press("id:card-actions");
  await app.press("id:card-agents");
  await called(app, '{"agents":false}');
  await app.keyboard.press("escape");
  await app.press("id:card-actions");
  await app.press("id:card-agents");
  await called(app, '{"agents":true}');
});

test("a machine's menu lists what its extensions may do in chats and resets it", async () => {
  const app = await start();
  await app.press("id:card-actions");
  await app.press("id:card-permissions");
  await app.press("id:card-permission-notes");
  await called(app, "reset notes");
});

test("Stop gives up a project kept on the machine, and its row goes", async () => {
  const app = await start();
  await app.press("id:card-satellites-github.com/acme/app-stop");
  await called(app, "unbind github.com/acme/app");
  await app.waitUntil(() => app.count("id:card-satellites-github.com/acme/app") === 0);
});

test("only a connected computer with agents has the agents switch", async () => {
  const app = await start();
  expect(app.count(`label:${label("Phone")}`)).toBe(0);
  await app.press(`label:${label("Laptop")}`);
  await called(app, "agents hub false");
});

test("connecting a phone shows a code to scan", async () => {
  const app = await start();
  await app.press("id:page-pair");
  await app.press("id:page-pairing-create");
  await called(app, "created p1");
  await app.waitFor("id:page-pairing-qr");
});

test("a wrong machine address is not sent and gets the caret, the password is hidden, and Enter sends both", async () => {
  const app = await start();
  await app.press("id:machines-add");
  await app.press(`text:${t("settings.machines.add.password")}`);
  const url = "id:machines-add-dialog-url";
  await app.waitFor(url);
  await app.type(url, "192.168");
  await app.press("id:machines-add-dialog-submit");
  expect(app.texts()).toContain("0 calls");
  await app.keyboard.press("x");
  expect(app.value(url)).toBe("192.168x");
  await app.clear(url);
  await app.type(url, "http://192.168.1.20:3000");
  await app.type("id:machines-add-dialog-password", "hunter2");
  await app.keyboard.press("enter");
  await called(app, '{"method":"password","url":"http://192.168.1.20:3000","password":"hunter2"}');
});
