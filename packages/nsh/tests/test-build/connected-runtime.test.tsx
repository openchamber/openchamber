import { expect, open, test } from "nsh/test";

test("the first mounted consumer reads the connected server from the shared runtime", async () => {
  const app = await open("./connected-runtime-app.tsx");
  expect(app.count("id:runtime-at-mount")).toBe(0);
  await app.press("id:open-connection");
  await app.waitFor("id:runtime-at-mount");
  expect(app.texts()).toContain("https://runtime.example.test https://runtime.example.test");
});

test("a window that opens on a server behind SSH gives the engine the app's own port from the start", async () => {
  const app = await open("./connected-runtime-ssh-app.tsx");
  await app.press("id:open-connection");
  await app.waitFor("id:clip-at-mount");
  expect(app.texts()).toContain("ssh https://runtime.example.test");
  expect(app.texts()).toContain("http://own-port.test/api/fs/raw?path=%2Fclip.mp4");
});
