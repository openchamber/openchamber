import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

test("a helper of the open chat shows its file at once", async () => {
  const app = await open("./mobile-file-requests-app.tsx");
  await app.press("id:child");
  await app.waitFor("text:files:1 chats:0");
  expect(app.count("text:notes.md")).toBe(0);
});

test("another chat's file waits behind a notice, whose button opens that chat and the file", async () => {
  const app = await open("./mobile-file-requests-app.tsx");
  await app.press("id:other");
  await app.waitFor("text:notes.md");
  await app.waitFor(`text:${t("chat.fileOpenRequest.toast.description", { session: "Other chat" })}`);
  await app.waitFor("text:files:0 chats:0");
  await app.press(`text:${t("chat.fileOpenRequest.toast.openSession")}`);
  await app.waitFor("text:files:1 chats:1");
});
