import { describe, expect, test } from "bun:test";
import {
  commentDraft,
  commentDraftKey,
  commentDraftScope,
  forgetCommentDraft,
  rememberCommentDraft
} from "@/components/references/referenceCommentDrafts";

describe("commentDraftScope", () => {
  test("with directory", () => {
    expect(commentDraftScope("local", "/repo", "octo", "https://x/1"));
  });
  test("null directory", () => {
    expect(commentDraftScope("local", null, "octo", "https://x/1"));
  });
  test("empty parts", () => {
    expect(commentDraftScope("", "", "", ""));
  });
});

describe("commentDraftKey", () => {
  test("with comment id", () => {
    expect(commentDraftKey("scope", "c1"));
  });
  test("without comment id", () => {
    expect(commentDraftKey("scope", undefined));
  });
});

describe("comment drafts store", () => {
  test("remember, read, overwrite, forget", () => {
    const key = commentDraftKey(commentDraftScope("rt", "/d", "me", "u"), "one");
    expect(commentDraft(key));
    rememberCommentDraft(key, "first");
    expect(commentDraft(key));
    rememberCommentDraft(key, "second \uD83D\uDC4B");
    expect(commentDraft(key));
    forgetCommentDraft(key);
    expect(commentDraft(key));
    forgetCommentDraft(key);
    expect(commentDraft(key));
  });
  test("empty body is kept", () => {
    rememberCommentDraft("empty-body", "");
    expect(commentDraft("empty-body"));
    forgetCommentDraft("empty-body");
  });
  test("limit of 20 evicts the oldest", () => {
    const keys = Array.from({ length: 22 }, (_, i) => `limit-${i}`);
    for (const key of keys)
      rememberCommentDraft(key, `body ${key}`);
    expect(keys.map((key) => commentDraft(key) ?? null));
    rememberCommentDraft("limit-2", "refreshed");
    rememberCommentDraft("limit-new", "new");
    expect([...keys, "limit-new"].map((key) => commentDraft(key) ?? null));
    for (const key of [...keys, "limit-new"])
      forgetCommentDraft(key);
  });
});
