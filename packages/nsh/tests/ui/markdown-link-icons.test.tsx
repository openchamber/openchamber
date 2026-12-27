import { expect, open, test } from "nsh/test";

const launch = () => open("./markdown-link-icons-app.tsx", { platform: "macos", width: 800, height: 1600 });
type App = Awaited<ReturnType<typeof launch>>;
const icons = (app: App, id: string) => app.count(`id:${id} >> id:markdown-link-icon`);

test("a site icon stands before every external link in a chat reply and in a description", async () => {
  const app = await launch();
  expect({ chat: icons(app, "chat"), description: icons(app, "description"), everywhere: icons(app, "everywhere") })
    .toEqual({ chat: 3, description: 1, everywhere: 6 });
  const icon = app.layout("id:description >> id:markdown-link-icon");
  expect({ width: icon?.width, height: icon?.height }).toEqual({ width: 18, height: 18 });
});

test("links inside the app, mail, code and exports get no site icon", async () => {
  const app = await launch();
  expect({ local: icons(app, "local"), copy: icons(app, "copy"), image: icons(app, "image") }).toEqual({ local: 0, copy: 0, image: 0 });
});

test("a link whose text names a file of the project loses its icon, one that names no file keeps it", async () => {
  const app = await launch();
  await app.waitUntil(() => icons(app, "file") === 1);
  expect(icons(app, "file")).toBe(1);
});

test("a linked picture has the icon of its link", async () => {
  const app = await launch();
  expect(icons(app, "badge")).toBe(1);
});

test("a site whose icon cannot load leaves only its link", async () => {
  const app = await launch();
  await app.failImages("https://icons.duckduckgo.com/ip3/tracker.example.com.ico");
  expect({ description: icons(app, "description"), chat: icons(app, "chat") }).toEqual({ description: 0, chat: 3 });
  expect(app.texts().join(" ")).toContain("the task");
});

test("a streamed reply shows the icon as its link arrives", async () => {
  const app = await launch();
  expect(icons(app, "streamed")).toBe(0);
  await app.press("id:more");
  expect(icons(app, "streamed")).toBe(1);
  await app.press("id:more");
  expect(icons(app, "streamed")).toBe(2);
});
