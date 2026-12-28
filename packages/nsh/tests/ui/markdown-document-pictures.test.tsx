import { expect, open, test } from "nsh/test";

const PICTURE_100_BY_50 = "iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAAAAACPXiFiAAAALElEQVR4nO3NMQEAAAwCIKMb3Qx7dkEB0geRSCQSiUQikUgkEolEIpFIJDcD7NPEiNYtp+MAAAAASUVORK5CYII=";

test("a document's own pictures are read beside it, also inside a link, and drawn at the size and with the room the document gives", async () => {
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
  const edges = (name: string) => {
    const box = app.layout(`label:${name} >> nth=1`);
    if (!box) throw new Error(`${name} is not drawn`);
    return { top: box.y, bottom: box.y + box.height };
  };
  const order = ["natural", "linked", "narrow", "square", "wide"];
  const expected = [10.4, 20.8, 20.8, 20.8];
  const rooms = order.slice(1).map((name, i) => edges(name).top - edges(order[i] ?? "").bottom);
  expect(rooms.map((room, i) => Math.abs(room - (expected[i] ?? 0)) <= 1 ? "same" : room)).toEqual(expected.map(() => "same"));
  expect([...asked].sort()).toEqual(["/project/badge.png", "/project/docs/near.png"]);
  await app.press("text:Foreign file");
  await app.press("text:Own file");
  await app.waitFor("text:Opened: /project/docs/guide.md");
});
