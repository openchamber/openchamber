import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { TABLE_MEASUREMENT_KEY } from "./use-markdown-table-measurement-keys";

const logOf = (app: App): string[] => JSON.parse(app.storage()[TABLE_MEASUREMENT_KEY] ?? "[]");

describe("useMarkdownTableMeasurement", () => {
  test("measures only once the table settled, then again when its container resizes", async () => {
    const app = await open("./use-markdown-table-measurement-app.tsx", { platform: "macos" });
    expect(logOf(app)).toEqual([]);
    await app.press("id:settle");
    await app.waitUntil(() => logOf(app).length === 1);
    expect(logOf(app)).toEqual(["read:120:300:none"]);
    await app.press("id:widen");
    await app.waitUntil(() => logOf(app).length === 2);
    expect(logOf(app).at(-1)).toBe("read:120:400:none");
  });

  test("passes the chat viewport only when the table measures against the chat", async () => {
    const app = await open("./use-markdown-table-measurement-app.tsx", { platform: "macos" });
    await app.press("id:settle");
    await app.press("id:chat");
    await app.waitUntil(() => logOf(app).length === 2);
    expect(logOf(app).at(-1)).toBe("read:120:300:500");
  });
});
