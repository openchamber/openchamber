import { expect, open, test } from "nsh/test";

const PICTURE_100_BY_50 = "iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAAAAACPXiFiAAAALElEQVR4nO3NMQEAAAwCIKMb3Qx7dkEB0geRSCQSiUQikUgkEolEIpFIJDcD7NPEiNYtp+MAAAAASUVORK5CYII=";

test("a document's own pictures are read beside it, also inside a link, and drawn at the size the document gives", async () => {
  const asked = new Set<string>();
  const app = await open("./markdown-document-pictures-app.tsx", { platform: "macos", modules: { "openchamber-native": {
    "Routes.request": async (_method: string, path: string) => {
      const url = new URL(path, "http://route.test");
      if (url.pathname !== "/api/fs/raw") return { status: 404, headers: [], body: [] };
      asked.add(url.searchParams.get("path") ?? "");
      return { status: 200, headers: [{ name: "content-type", value: "image/png" }], body: Array.from(atob(PICTURE_100_BY_50), (character) => character.charCodeAt(0)) };
    },
  } } });
  const sizes = { narrow: [60, 30], square: [80, 80], wide: [400, 200] };
  const drawn = () => Object.fromEntries(Object.keys(sizes).map((name) => {
    const box = app.layout(`label:${name} >> nth=1`);
    return [name, box && [box.width, box.height]];
  }));
  await app.waitUntil(() => ["natural", "linked", ...Object.keys(sizes)].every((name) => app.count(`label:${name}`) === 2) && drawn().wide?.[1] === 200);
  expect(drawn()).toEqual(sizes);
  expect([...asked].sort()).toEqual(["/project/badge.png", "/project/docs/near.png"]);
  await app.press("text:Foreign file");
  await app.press("text:Own file");
  await app.waitFor("text:Opened: /project/docs/guide.md");
});
