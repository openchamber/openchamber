import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { FILE_COMMENTS_DRAFTS_KEY } from "./file-comments-keys";

type Draft = { source: string; fileLabel: string; startLine: number; endLine: number; text: string; origin?: { kind: string } };

const drafts = (app: App): Draft[] => JSON.parse(app.storage()[FILE_COMMENTS_DRAFTS_KEY] ?? "[]");
const FILE = "src/api/client.ts";
const FIELD = `label:${FILE}`;

async function commentOn(app: App, text: string) {
  await app.hover(`id:entry-${FILE}-header`);
  await app.waitFor(`id:entry-${FILE}-comment`);
  expect(app.accessibility(`id:entry-${FILE}-comment`)?.name).toBe(t("inlineComment.actions.commentOnFile"));
  await app.press(`id:entry-${FILE}-comment`);
  await app.waitFor(`id:entry-${FILE}-file-comment-editor`);
  await app.type(FIELD, text);
  expect(app.value(FIELD)).toBe(text);
  await app.keyboard.press("enter");
}

describe("whole-file comments in the Git diff", () => {
  test("a comment goes to the composer's drafts and shows on its file alone", async () => {
    const app = await open("./file-comments-app.tsx", { platform: "macos", width: 600, height: 600 });
    await commentOn(app, "Why three attempts");
    await app.waitUntil(() => drafts(app).length === 1);
    const [draft] = drafts(app);
    expect({ ...draft, origin: draft?.origin?.kind }).toMatchObject({
      source: "diff", fileLabel: FILE, startLine: 0, endLine: 0, text: "Why three attempts", origin: "working-tree",
    });
    expect(app.count(`id:entry-${FILE}-file-comment-editor`)).toBe(0);
    expect(app.count(`id:entry-${FILE}-file-comment-cards`)).toBe(1);
    expect(app.count("id:entry-src/api/retry.ts-file-comment-cards")).toBe(0);
  });

  test("its card edits and deletes the draft", async () => {
    const app = await open("./file-comments-app.tsx", { platform: "macos", width: 600, height: 600 });
    await commentOn(app, "First wording");
    await app.waitFor(`label:${t("inlineComment.actions.editComment")}`);
    await app.press(`label:${t("inlineComment.actions.editComment")}`);
    await app.waitFor(`id:entry-${FILE}-file-comment-editor`);
    expect(app.value(FIELD)).toBe("First wording");
    expect(app.count(`id:entry-${FILE}-file-comment-cards`)).toBe(0);
    await app.clear(FIELD);
    await app.type(FIELD, "Second wording");
    await app.keyboard.press("enter");
    await app.waitUntil(() => drafts(app)[0]?.text === "Second wording");
    expect(drafts(app).length).toBe(1);
    await app.press(`label:${t("inlineComment.actions.deleteComment")}`);
    await app.waitUntil(() => drafts(app).length === 0);
    expect(app.count(`id:entry-${FILE}-file-comment-cards`)).toBe(0);
  });
});
