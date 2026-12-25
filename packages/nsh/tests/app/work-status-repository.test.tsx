import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CHECKOUT, LOCAL } from "./work-status-repository-keys";

const openApp = () => open("./work-status-repository-app.tsx", { width: 600, height: 500, platform: "macos" });
const press = async (app: App, id: string) => {
  await app.press(`id:${id}`);
  await app.wait(400);
};

describe("what the Project section of Work status reads", () => {
  test("a chat on another machine names it", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("none");
    await press(app, "machine");
    expect(app.texts()).toContain("Workshop");
    expect(app.texts().some((text) => text.includes(`ensure ${CHECKOUT}`))).toBe(true);
  });

  test("a refresh hint for the chat's folder reads its status again", async () => {
    const app = await openApp();
    await press(app, "clear");
    await press(app, "hint");
    expect(app.texts()).toContain(`fetch ${LOCAL}`);
  });

  test("with the section turned off a hint reads nothing, and the end of a turn still does", async () => {
    const app = await openApp();
    await press(app, "hide-section");
    await press(app, "clear");
    await press(app, "hint");
    expect(app.texts()).toContain("no reads");
    await press(app, "turn");
    expect(app.texts()).toContain(`fetch ${LOCAL}`);
  });
});
