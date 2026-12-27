import { expect, open, test } from "nsh/test";

test("the header opens a project of this computer in the chosen app", async () => {
  const app = await open("./header-open-in-app.tsx", { platform: "macos" });
  await app.waitFor("id:header-open-in");
  expect(app.accessibility("id:header-open-in")?.name).toBe("Open in Finder");
  await app.press("id:header-open-in");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("local")));
  expect(app.texts()).toContain("local finder /srv/app");
});

for (const machine of ["elsewhere", "ssh"]) {
  test(`a folder on another machine (${machine}) is not offered to this computer's apps`, async () => {
    const app = await open("./header-open-in-app.tsx", { platform: "macos" });
    await app.waitFor("id:header-open-in");
    await app.press(`id:${machine}`);
    await app.waitUntil(() => app.count("id:header-open-in") === 0);
    expect(app.count("id:header-open-in")).toBe(0);
  });
}
