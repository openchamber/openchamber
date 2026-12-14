import { expect, open, test } from "nsh/test";

const fixture = () => open("./preview-return-scroll-app.tsx", { platform: "macos" });

test("each preview starts at its own top and the list returns to its saved offset", async () => {
  const app = await fixture();
  const top = () => app.layout("id:top-first")?.y;
  const start = top();
  expect(start).toBeDefined();
  await app.scroll("id:scroll-first", 900);
  const place = top();
  expect(place).not.toBe(start);
  await app.host.send("preview", "a");
  await app.waitUntil(() => app.texts().includes("a") && top() === start);
  await app.scroll("id:scroll-first", 100);
  expect(top()).not.toBe(start);
  await app.host.send("preview", "b");
  await app.waitUntil(() => app.texts().includes("b") && top() === start);
  await app.host.send("preview", "back");
  await app.waitUntil(() => app.texts().includes("list") && top() === place);
});

test("a replacement viewport starts fresh and remembers only its own position", async () => {
  const app = await fixture();
  await app.scroll("id:scroll-first", 900);
  await app.host.send("preview", "replace");
  await app.waitFor("id:scroll-second");
  const top = () => app.layout("id:top-second")?.y;
  const start = top();
  expect(start).toBeDefined();
  await app.host.send("preview", "a");
  await app.waitUntil(() => app.texts().includes("a") && top() === start);
  await app.host.send("preview", "back");
  await app.waitUntil(() => app.texts().includes("list") && top() === start);
  await app.scroll("id:scroll-second", 500);
  const place = top();
  expect(place).not.toBe(start);
  await app.host.send("preview", "a");
  await app.waitUntil(() => app.texts().includes("a") && top() === start);
  await app.host.send("preview", "back");
  await app.waitUntil(() => app.texts().includes("list") && top() === place);
});
