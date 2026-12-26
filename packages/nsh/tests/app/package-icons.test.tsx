import { expect, open, test } from "nsh/test";

test("an extension's icon in the command palette and in a panel tab is asked for through the signed-in connection", async () => {
  const asked: string[] = [];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>';
  const app = await open("./package-icons-app.tsx", { platform: "macos", modules: { "openchamber-native": {
    "Routes.request": async (_method: string, path: string) => {
      asked.push(path);
      return { status: 200, headers: [{ name: "content-type", value: "image/svg+xml" }], body: [...new TextEncoder().encode(svg)] };
    },
  } } });
  const icons = ["/api/guests/in-palette/icon.svg", "/api/guests/in-tab/icon.svg"];
  await app.waitUntil(() => icons.every((icon) => asked.includes(icon)));
  expect(asked.filter((path) => icons.includes(path)).sort()).toEqual(icons);
});
