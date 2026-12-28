import { expect, open, test } from "nsh/test";

const start = (platform: "windows" | "linux" | "web") => open("./unavailable-browser-tabs-app.tsx", { platform, width: 500, height: 300 });

for (const platform of ["windows", "linux"] as const) {
  test(`a Browser tab left in the profile closes with its panel on ${platform}`, async () => {
    const app = await start(platform);
    await app.waitFor("text:panel closed");
    expect(app.texts()).toContain("tabs: ");
    await app.press("id:notes");
    expect(app.texts()).toContain("panel open");
    expect(app.texts()).toContain("tabs: notes");
  });
}

test("a Browser tab stays where the panel works", async () => {
  const app = await start("web");
  expect(app.texts()).toContain("panel open");
  expect(app.texts()).toContain("tabs: browser");
});
