import { expect, open, test } from "nsh/test";

test("a phone draws its replay and its connection screen once their code has come", async () => {
  const replay = await open("../../App.tsx", { platform: "ios", width: 390, height: 844, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
  await replay.waitUntil(() => replay.count("id:mobile-chat") === 1);
  const phone = await open("../../App.tsx", { platform: "ios", width: 390, height: 844 });
  await phone.waitUntil(() => phone.count("text:Connect by address") === 1);
  expect(phone.count("id:mobile-chat")).toBe(0);
});
