import { open, test } from "nsh/test";
__CONNECTED_IMPORT__

const ENTRY = "__ENTRY__";
const FIXTURES = "__FIXTURES__";
const MODE = "__MODE__";
const SCROLLS = Number("__SCROLLS__");
const STEP = Number("__STEP__");
const PARAMS: Record<string, string> = JSON.parse('__PARAMS__');

test("hot modules stay idle while the reply streams and the transcript scrolls", async () => {
  const app = await open(ENTRY, { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: FIXTURES, ...PARAMS } } });
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("Worked")), { timeout: 60_000 });
  await app.wait(1500);
  __WAIT_SEEDS__
  console.log("PHASE opened");
  if (MODE === "opened") return;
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
  __ASSERT_TRANSITIONS__
  console.log("PHASE end");
}, 600_000);
