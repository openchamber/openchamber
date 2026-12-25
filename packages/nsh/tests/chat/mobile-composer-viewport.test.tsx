import { expect, open, test } from "nsh/test";

test("the expanded mobile composer gets the chat viewport and keeps the draft on resize", async () => {
  const app = await open("../../App.tsx", {
    platform: "ios",
    width: 390,
    height: 844,
    host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  const input = "id:composer-input";
  const inputHeight = () => app.layout(input)?.height ?? 0;

  await app.waitFor(input);
  await app.type(input, "A draft to keep");
  const compact = inputHeight();
  expect(compact).toBeGreaterThan(0);

  await app.keyboard.press("mod+shift+e");
  await app.waitUntil(() => inputHeight() > compact + 100);
  const expanded = inputHeight();

  await app.setViewport(390, 650);
  await app.waitUntil(() => inputHeight() < expanded - 100);
  expect(inputHeight()).toBeGreaterThan(compact + 100);
  expect(app.value(input)).toBe("A draft to keep");

  await app.keyboard.press("escape");
  await app.waitUntil(() => inputHeight() <= compact);
  expect(app.value(input)).toBe("A draft to keep");
});

test("opening and closing the model sheet returns typing to the mobile draft", async () => {
  const app = await open("../../App.tsx", {
    platform: "ios",
    width: 390,
    height: 844,
    clock: {},
    host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  const input = "id:composer-input";
  await app.waitFor(input);
  await app.type(input, "A");
  await app.press("id:model-chip");
  await app.waitUntil(() => app.shows("text:Model"));
  await app.press("label:Close");
  await app.waitUntil(() => !app.shows("text:Model"));
  await app.wait(200);
  await app.keyboard.press("b");
  expect(app.value(input)).toBe("Ab");
});
