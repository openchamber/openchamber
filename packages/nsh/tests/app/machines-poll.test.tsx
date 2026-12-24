import { expect, open, test } from "nsh/test";

test("the Add machine dialog keeps its text and focus while the machine list is polled", async () => {
  const app = await open("./machines-poll-app.tsx", { platform: "linux", width: 1280, height: 900 });
  await app.press("id:machines-add");
  await app.waitFor("id:machines-add-dialog-link");
  await app.type("id:machines-add-dialog-link", "first");
  const before = Number(app.texts()[0]);
  for (const step of [1, 2, 3]) {
    await app.setViewport(1280, 900 + step);
    expect(Number(app.texts()[0])).toBe(before + step);
    expect(app.count("id:machines-add-dialog")).toBe(1);
    expect(app.value("id:machines-add-dialog-link")).toBe("first");
  }
  await app.keyboard.press("x");
  expect(app.value("id:machines-add-dialog-link")).toBe("firstx");
});
