import { describe, expect, open, test } from "nsh/test";

const openEditor = async () => {
  const app = await open("./code-mirror-editor-git-hunks-app.tsx", { platform: "linux", width: 1100, height: 700 });
  await app.waitFor("text:marks 3");
  return app;
};
type App = Awaited<ReturnType<typeof openEditor>>;

const HUNK = "id:git-hunk";
const openAt = async (app: App, line: string, place: string) => {
  await app.press(`label:${line}`);
  await app.waitFor(`text:${place}`);
  await app.waitFor(HUNK);
};
const closed = (app: App) => app.waitUntil(() => app.count(HUNK) === 0);

describe("an open Git change in the file editor", () => {
  test("shows the old lines, and a second press on its mark closes it", async () => {
    const app = await openEditor();
    await openAt(app, "Edited line", "modified after 2");
    expect(app.count(`${HUNK} >> text:two`)).toBe(1);
    await openAt(app, "Deleted line", "deleted after 3");
    expect(app.count(`${HUNK} >> text:two`)).toBe(0);
    expect(app.count(`${HUNK} >> text:four`)).toBe(1);
    await app.press("label:Deleted line");
    await closed(app);
    await app.press("label:Plain line");
    await app.wait(100);
    expect(app.count(HUNK)).toBe(0);
  });

  test("Revert puts the old lines back as one edit that undo takes back", async () => {
    const app = await openEditor();
    await openAt(app, "Edited line", "modified after 2");
    await app.press("label:Revert");
    await app.waitUntil(() => app.value("id:editor") === "one\ntwo\nthree\nfive\nsix\nseven\n");
    await closed(app);
    await app.waitFor("text:marks 2");
    await app.keyboard.press("mod+z");
    await app.waitUntil(() => app.value("id:editor") === "one\nTWO\nthree\nfive\nsix\nseven\n");
  });

  test("Revert restores deleted lines and takes added ones out", async () => {
    const app = await openEditor();
    await openAt(app, "Added line", "added after 6");
    await app.press("label:Revert");
    await app.waitUntil(() => app.value("id:editor") === "one\nTWO\nthree\nfive\nsix\n");
    await openAt(app, "Deleted line", "deleted after 3");
    await app.press("label:Revert");
    await app.waitUntil(() => app.value("id:editor") === "one\nTWO\nthree\nfour\nfive\nsix\n");
  });

  test("Escape closes it before the find bar, and Close leaves the text focused", async () => {
    const app = await openEditor();
    await app.press("label:Focus editor");
    await app.keyboard.press("mod+f");
    await app.waitFor("label:Find");
    await openAt(app, "Edited line", "modified after 2");
    await app.press("label:Focus editor");
    await app.keyboard.press("escape");
    await closed(app);
    expect(app.count("label:Find")).toBe(1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("label:Find") === 0);
    await openAt(app, "Edited line", "modified after 2");
    await app.press("label:Close");
    await closed(app);
    await app.keyboard.press("x");
    await app.waitUntil(() => (app.value("id:editor") ?? "").includes("x"));
  });

  test("it moves with its lines and stays open over a new status, but not over another file", async () => {
    const app = await openEditor();
    await openAt(app, "Edited line", "modified after 2");
    await app.press("label:Type above");
    await app.waitFor("text:modified after 3");
    await app.waitFor("text:marks 4");
    await app.press("label:New status");
    await app.wait(400);
    expect(app.count(HUNK)).toBe(1);
    await app.press("label:Revert");
    await app.waitUntil(() => app.value("id:editor") === "zero\none\ntwo\nthree\nfive\nsix\nseven\n");
    await app.press("label:Plain line");
    await app.waitFor("text:added after 1");
    await app.press("label:Other file");
    await closed(app);
  });

  test("a read-only file offers no Revert", async () => {
    const app = await openEditor();
    await app.press("label:Read only");
    await openAt(app, "Edited line", "modified after 2");
    expect(app.count("label:Revert")).toBe(0);
    expect(app.count("label:Close")).toBe(1);
  });

  test("its buttons use the interface font chosen in Settings, its lines the code font", async () => {
    const app = await openEditor();
    await openAt(app, "Edited line", "modified after 2");
    const fontOf = (text: string) => app.spanStyle(`${HUNK} >> text:${text}`).fontFamily ?? "";
    expect(fontOf("Revert")).toContain("system-ui");
    await app.press("label:Inter font");
    await app.waitUntil(() => fontOf("Revert").includes("Inter"));
    expect(fontOf("two")).not.toContain("Inter");
  });
});
