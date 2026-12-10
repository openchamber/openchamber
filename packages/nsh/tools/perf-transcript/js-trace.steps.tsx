import { open, test } from "nsh/test";

const FIXTURES = "__FIXTURES__";
const SCROLLS = Number("__SCROLLS__");
const STEP = Number("__STEP__");

test("transcript js trace", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: FIXTURES } } });
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("Worked")), { timeout: 60_000 });
  await app.wait(1500);
  console.log("PHASE stream");
  await app.type("id:composer-input", "Explain the next part in depth.");
  await app.press("id:send");
  await app.waitUntil(() => app.texts().includes("Working"), { timeout: 10_000 });
  await app.waitUntil(() => !app.texts().includes("Working"), { timeout: 120_000 });
  await app.wait(1500);
  console.log("PHASE scroll-up");
  for (let at = 0; at < SCROLLS; at += 1) await app.scroll("id:transcript", -STEP);
  console.log("PHASE scroll-down");
  for (let at = 0; at < SCROLLS; at += 1) await app.scroll("id:transcript", STEP);
  console.log("PHASE end");
}, 600_000);
