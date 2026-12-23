import { expect, open, test } from "nsh/test";

test("the side transcript keeps drawing the reply after its forms or connection change", async () => {
  const app = await open("./side-transcript-app.tsx", {
    platform: "macos", width: 800, height: 600, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  const line = (name: string) => app.texts().find((text) => text.startsWith(name)) ?? "";
  await app.waitUntil(() => line("rows ").endsWith("busy false") && !line("rows ").startsWith("rows 0 "));
  const revision = line("revision ");
  const rows = line("rows ");
  await app.press("id:follow");
  await app.waitUntil(() => line("revision ") !== revision);
  await app.press("id:reply");
  await app.waitUntil(() => line("rows ") !== rows);
  expect(line("rows ")).not.toBe(rows);
});
