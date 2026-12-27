import { expect, open, test } from "nsh/test";

test("the header opens a project of this computer in the chosen app", async () => {
  const app = await open("./header-open-in-app.tsx", { platform: "macos" });
  await app.waitFor("id:header-open-in");
  expect(app.accessibility("id:header-open-in")?.name).toBe("Open in Finder");
  await app.press("id:header-open-in");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("local")));
  expect(app.texts()).toContain("local finder /srv/app");
});

test("a folder on a machine reached without SSH is not offered to this computer's apps", async () => {
  const app = await open("./header-open-in-app.tsx", { platform: "macos" });
  await app.waitFor("id:header-open-in");
  await app.press("id:elsewhere");
  await app.waitUntil(() => app.count("id:header-open-in") === 0);
  expect(app.count("id:header-open-in")).toBe(0);
});

test("a folder on an SSH machine is offered to the editors that open it over SSH", async () => {
  const app = await open("./header-open-in-app.tsx", { platform: "macos" });
  await app.waitFor("id:header-open-in");
  await app.press("id:ssh");
  await app.waitUntil(() => app.accessibility("id:header-open-in")?.name === "Open in Zed");
  await app.press("id:header-open-in");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("over ssh")));
  expect(app.texts()).toContain("over ssh zed /srv/app host:box");
});

test("the button sits in the middle of the header's row, as its neighbours do", async () => {
  const app = await open("./header-open-in-app.tsx", { platform: "macos" });
  await app.waitFor("id:header-open-in");
  const middle = (id: string) => {
    const box = app.layout(id);
    return box && box.y + box.height / 2;
  };
  expect(middle("id:header-open-in")).toBeGreaterThan(0);
  expect(middle("id:header-open-in")).toBe(middle("id:header-row"));
});
