import { expect, open, test } from "nsh/test";

type Save = (name: string, extension: string, contents: string) => Promise<string | null>;

const openApp = async (content: "tool" | "card", save: Save) => {
  const app = await open("./markdown-table-download-app.tsx", {
    platform: "macos", width: 800, height: 600, host: { params: { content } }, modules: { "openchamber-native": { "DesktopNative.save": save } },
  });
  await app.waitFor(DOWNLOAD);
  return app;
};
const DOWNLOAD = "role:button[Download table]";
const files = {
  tool: [
    ["table.csv", "csv", 'Name,Note\n"Pears, green",https://docs.example.test/a\na|b,"say ""hi"""'],
    ["table.md", "md", '| Name | Note |\n| --- | --- |\n| Pears, green | [guide](https://docs.example.test/a) |\n| a\\|b | say "hi" |'],
  ],
  card: [
    ["table.csv", "csv", 'Name,Trend\nBuilds,"1, 2, 3"'],
    ["table.md", "md", "| Name | Trend |\n| --- | --- |\n| Builds | 1, 2, 3 |"],
  ],
};

for (const content of ["tool", "card"] as const) {
  test(`Download on the desktop hands the save dialog the file React downloads from a ${content} table`, async () => {
    const saved: string[][] = [];
    const app = await openApp(content, async (...file) => {
      saved.push(file);
      return `/tmp/${file[0]}`;
    });
    for (const [index, format] of ["CSV", "Markdown"].entries()) {
      await app.press(DOWNLOAD);
      await app.waitFor(`role:menuitem[${format}]`);
      await app.press(`role:menuitem[${format}]`);
      expect(saved).toEqual(files[content].slice(0, index + 1));
    }
  });
}

test("a table that could not be saved says so", async () => {
  const app = await openApp("tool", async () => { throw new Error("Failed to save file: read-only"); });
  await app.press(DOWNLOAD);
  await app.waitFor("role:menuitem[CSV]");
  await app.press("role:menuitem[CSV]");
  await app.waitFor("text:Save failed");
});
