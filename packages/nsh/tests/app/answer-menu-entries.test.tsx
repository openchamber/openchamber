import { expect, open, test } from "nsh/test";

test("an answer offers Save as plan and runs with other models with a pointer, and neither on a phone", async () => {
  const pointer = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "message-actions" } } });
  await pointer.hover("id:transcript-row-t:m2:text:0");
  await pointer.press("id:transcript-row-f:m2 >> label:Continue from this answer");
  for (const label of ["Ask other models", "Start new multi-run from this answer"]) await pointer.waitFor(`text:${label}`);
  await pointer.keyboard.press("escape");
  await pointer.waitFor("text:Ask other models", { state: "gone" });
  await pointer.hover("id:transcript-row-t:m2:text:0");
  await pointer.press("id:transcript-row-f:m2 >> label:More actions");
  await pointer.waitFor("text:Save as plan");

  const phone = await open("./chat-app.tsx", { platform: "ios", width: 390, height: 844, host: { params: { case: "message-actions" } } });
  await phone.press("id:transcript-row-f:m2 >> label:More actions");
  await phone.waitFor("text:Start new session from this answer");
  for (const label of ["Save as plan", "Ask other models", "Start new multi-run from this answer"]) expect(phone.count(`text:${label}`)).toBe(0);
});
