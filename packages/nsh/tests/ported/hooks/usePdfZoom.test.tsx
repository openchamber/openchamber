import { expect, open, test } from "nsh/test";

const fixture = () => open("./usePdfZoom-app.tsx", { platform: "macos" });

for (const trigger of ["center", "pinch"]) {
  test(`${trigger} keeps the same point on the second page across both axes`, async () => {
    const app = await fixture();
    await app.press(`id:${trigger}`);
    expect(app.texts()).toContain("width:600");
    expect(app.texts()).toContain("offset:142:884");
  });
}

test("ordinary wheel does not zoom, but modified wheel does and the toolbar respects the ceiling", async () => {
  const app = await fixture();
  await app.press("id:wheel");
  expect(app.texts()).toContain("wheel:false");
  expect(app.texts()).toContain("width:300");
  await app.press("id:modified-wheel");
  expect(app.texts()).toContain("wheel:true");
  expect(app.texts()).not.toContain("width:300");
  await app.press("id:maximum");
  expect(app.texts()).toContain("width:1800");
});
