import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

import { CANVAS_CALLS_KEY, FILE_A, FILE_B, TEXT_A, TEXT_A_CHANGED, TEXT_B } from "./file-canvas-keys";

const callList = z.array(z.string());
const calls = (app: App): string[] => callList.parse(JSON.parse(app.storage()[CANVAS_CALLS_KEY] ?? "[]"));
const openCanvas = () => open("./file-canvas-app.tsx", { platform: "macos", width: 600, height: 600 });

describe("useFileCanvas with live bindings", () => {
  test("an extension editor opens a text file only once it is loaded, with the file's content", async () => {
    const app = await openCanvas();
    await app.press("id:select-a");
    expect(app.count("id:canvas")).toBe(0);
    await app.press("id:loaded-a");
    await app.waitFor("id:canvas");
    expect(calls(app)).toEqual([`open:${FILE_A}:${TEXT_A}`]);
  });

  test("switching tabs opens the next file in a new editor, never the previous file's content", async () => {
    const app = await openCanvas();
    await app.press("id:loaded-a");
    await app.waitUntil(() => calls(app).length === 1);
    await app.press("id:select-b");
    await app.waitUntil(() => app.count("id:canvas") === 0);
    await app.press("id:loaded-b");
    await app.waitUntil(() => calls(app).length === 2);
    expect(calls(app)).toEqual([`open:${FILE_A}:${TEXT_A}`, `open:${FILE_B}:${TEXT_B}`]);
  });

  test("a change on disk reopens the extension editor with the new file content, never the previous draft", async () => {
    const app = await open("./file-canvas-external-app.tsx", { platform: "macos", width: 600, height: 600 });
    await app.waitUntil(() => calls(app).length === 1);
    await app.press("id:external-change");
    await app.waitUntil(() => calls(app).length === 2);
    expect(calls(app)).toEqual([`open:${FILE_A}:${TEXT_A}`, `open:${FILE_A}:${TEXT_A_CHANGED}`]);
  });
});
