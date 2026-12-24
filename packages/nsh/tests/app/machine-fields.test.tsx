import { expect, open, test } from "nsh/test";

for (const [name, field] of [["folder", "id:folder-input"], ["domain", "id:domain"]] as const) {
  test(`the ${name} field in Machines keeps the focus while its text changes and saves on Enter`, async () => {
    const app = await open("./machine-fields-app.tsx", { platform: "linux", width: 1280, height: 900 });
    await app.type(field, "a");
    for (const letter of ["b", "c"]) await app.keyboard.press(letter);
    expect(app.value(field)).toBe("abc");
    expect(app.texts()).toContain("nothing saved");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain(`${name} abc`);
  });
}
