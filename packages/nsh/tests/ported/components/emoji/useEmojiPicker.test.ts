import { describe, expect, open, test } from "nsh/test";

const openEmoji = () => open("./useEmojiPicker.fixture.tsx");
const field = "id:field";

describe("textarea emoji picker", () => {
  test("a typed shortcode suggests emoji and Enter inserts it instead of submitting", async () => {
    const app = await openEmoji();
    await app.type(field, "shipped :tad");
    await app.waitFor("text::tada:");
    await app.keyboard.press("enter");
    expect(app.value(field)).toBe("shipped 🎉 ");
    expect(app.texts()).toContain("submitted:0 escaped:0");
    expect(app.count("id:picker")).toBe(0);
  });

  test("no match lets Enter submit, and Escape dismisses a live picker without dismissing the owner", async () => {
    const app = await openEmoji();
    await app.type(field, "a :zzzzqq");
    expect(app.count("id:picker")).toBe(0);
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("submitted:1 escaped:0");
    await app.clear(field);
    await app.type(field, "a :rock");
    await app.waitFor("text::rock:");
    await app.keyboard.press("escape");
    expect(app.count("id:picker")).toBe(0);
    expect(app.texts()).toContain("submitted:1 escaped:0");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("submitted:2 escaped:0");
  });

  test("a paste and disabled input never open a picker", async () => {
    const app = await openEmoji();
    await app.paste(field, { text: "shipped :tad" });
    expect(app.count("id:picker")).toBe(0);
    await app.clear(field);
    await app.press("id:toggle");
    await app.type(field, ":tad");
    expect(app.count("id:picker")).toBe(0);
  });

  test("a dictated transcript that arrives while the list is open survives Enter", async () => {
    const app = await openEmoji();
    await app.type(field, ":tad");
    await app.waitFor("text::tada:");
    await app.keyboard.press("ctrl+d");
    expect(app.value(field)).toBe(":tad hello");
    expect(app.count("id:picker")).toBe(0);
    await app.keyboard.press("enter");
    expect(app.value(field)).toBe(":tad hello");
    expect(app.texts()).toContain("submitted:1 escaped:0");
  });

  test("Enter and Escape pressed before the list appears reach the field", async () => {
    const app = await openEmoji();
    await app.press("id:hold-list");
    await app.type(field, ":zzq");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("submitted:1 escaped:0");
    await app.keyboard.press("escape");
    expect(app.texts()).toContain("submitted:1 escaped:1");
  });
});
