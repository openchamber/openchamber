import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openChat = async (platform: "ios" | "macos", width: number) => {
  const app = await open("./show-more-app.tsx", {
    platform, width, height: 6000, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitUntil(() => app.texts().includes("Edit File"), { timeout: 5000 });
  return app;
};
const step = (app: App, from: string, to: string) => {
  const [first, second] = [app.layout(from), app.layout(to)];
  if (!first || !second) throw new Error(`${from} or ${to} is not on the screen`);
  return second.y - first.y;
};

for (const [name, platform, width, height] of [
  ["36 px high on a touch phone", "ios", 390, 36],
  ["32 px high with a mouse", "macos", 1280, 32],
] as const) {
  test(`fold, reasoning, group and tool rows are ${name}, as in React`, async () => {
    const app = await openChat(platform, width);
    expect(app.layout("label:Expand reasoning trace >> nth=0")?.height).toBe(height);
    expect(step(app, "text:Edit File >> nth=0", "text:Edit File >> nth=1")).toBe(height);
    if (app.count("text:Search Files") === 0) await app.press("text:Explored codebase");
    await app.waitFor("text:Search Files");
    expect(step(app, "text:Explored codebase", "text:Read File >> nth=0")).toBe(height);
    expect(step(app, "text:Read File >> nth=0", "text:Search Files >> nth=0")).toBe(height);
  });
}
