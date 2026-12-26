import { expect, open, test } from "nsh/test";

const openReply = () => open("./reply-link-looks-app.tsx", { platform: "macos", width: 900, height: 700 });
type App = Awaited<ReturnType<typeof openReply>>;
const icons = (app: App) => app.count("id:reply-link-icon");
const did = (app: App) => app.accessibility("id:did")?.name;

test("web links have their site's icon, and one that names a file of the project loses it", async () => {
  const app = await openReply();
  expect(icons(app)).toBe(4);
  await app.press("id:settle");
  await app.waitUntil(() => icons(app) === 3);
  expect(icons(app)).toBe(3);
});

test("a link named as a file opens the file, and one whose file is gone its address", async () => {
  const app = await openReply();
  await app.press("id:settle");
  await app.waitUntil(() => icons(app) === 3);
  await app.press("text:src/api/client.ts");
  await app.waitUntil(() => did(app) !== "nothing");
  expect(did(app)).toBe("opened /project/src/api/client.ts of /project");
  await app.press("text:src/gone.ts");
  expect(did(app)).toBe("link https://docs.example.test/gone");
});

test("an install link is a button that asks to install, a wrong one stays a link", async () => {
  const app = await openReply();
  expect(app.count("id:reply-install-link")).toBe(1);
  await app.press("id:reply-install-link");
  expect(did(app)).toBe("install https://example.test/ext");
  await app.press("text:half install");
  expect(did(app)).toBe("link openchamber://extensions/install?path=ext");
});

test("a site without an icon leaves only its link", async () => {
  const app = await openReply();
  await app.failImages("https://icons.duckduckgo.com/ip3/auto.example.test.ico");
  expect(icons(app)).toBe(3);
});
