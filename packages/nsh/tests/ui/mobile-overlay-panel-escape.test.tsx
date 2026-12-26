import { describe, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./mobile-overlay-panel-escape-app.tsx");
  await app.press("id:open-panel");
  await app.waitFor("text:panel:true upper:false dialog:false aborts:0");
  return app;
};

describe("Escape over a chat whose shortcut also listens to it", () => {
  test("closes the panel and leaves the chat's shortcut alone, then reaches the shortcut again", async () => {
    const app = await start();
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:0");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:1");
  });

  test("closes the panel once from its focused search field", async () => {
    const app = await start();
    await app.type("id:search", "mo");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:0");
  });

  test("closes a dialog over the panel first, also from the dialog's field", async () => {
    const app = await start();
    await app.press("id:open-dialog");
    await app.waitFor("text:panel:true upper:false dialog:true aborts:0");
    await app.type("id:dialog-field", "mo");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:true upper:false dialog:false aborts:0");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:0");
  });

  test("closes the upper of two panels first", async () => {
    const app = await start();
    await app.press("id:open-upper");
    await app.waitFor("text:panel:true upper:true dialog:false aborts:0");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:true upper:false dialog:false aborts:0");
    await app.keyboard.press("escape");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:0");
  });

  test("every open panel closes when a link leads elsewhere", async () => {
    const app = await start();
    await app.press("id:open-upper");
    await app.waitFor("text:panel:true upper:true dialog:false aborts:0");
    await app.press("id:close-all");
    await app.waitFor("text:panel:false upper:false dialog:false aborts:0");
  });
});
