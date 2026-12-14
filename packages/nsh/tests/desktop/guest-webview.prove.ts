import { open, test } from "nsh/test";

test("a registered extension answers through the native guest WebView", async () => {
  const app = await open("../../bundle.tsx", { width: 1280, height: 850 });
  const railButton = "role:button[Guest WebView proof]";
  await app.waitFor(railButton, { timeout: 30_000 });
  await app.press(railButton);
  const receipt = "NSH guest proof: SDK ready, tracker NOT_GRANTED";
  await app.waitUntil(() => app.texts().includes(receipt), { timeout: 30_000 });
  console.log(receipt);
}, 90_000);

test("a service-only extension displays its frame again after switching tabs", async () => {
  const app = await open("../../bundle.tsx", { width: 1280, height: 850 });
  const railButton = "role:button[Guest service proof]";
  const surface = "role:group[Live view of Guest service proof]";
  const frame = "Proof frame from guest service";
  await app.waitFor(railButton, { timeout: 30_000 });
  await app.press(railButton);
  await app.waitFor(surface);
  await app.waitUntil(() => app.texts().includes(frame), { timeout: 30_000 });
  await app.press("role:button[Git]");
  await app.waitUntil(() => !app.shows(surface) && !app.texts().includes(frame));
  await app.press(railButton);
  await app.waitFor(surface);
  await app.waitUntil(() => app.texts().includes(frame), { timeout: 30_000 });
  console.log("NSH guest proof: service frame visible after opening and reopening");
}, 100_000);
