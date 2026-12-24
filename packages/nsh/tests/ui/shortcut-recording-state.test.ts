import { expect, open, test } from "nsh/test";

const recordedIn = async (userAgent: string) => {
  const app = await open("./shortcut-recording-state-app.tsx", { platform: "web", host: { params: { userAgent } } });
  return app.texts()[0];
};

test("a Mac's browser records Command as the app's modifier, as React does", async () => {
  expect(await recordedIn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0.0.0")).toBe("mod+n | ctrl+n");
});

test("a browser on another system records Control as the app's modifier", async () => {
  expect(await recordedIn("Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0.0.0")).toBe("super+n | mod+n");
});
