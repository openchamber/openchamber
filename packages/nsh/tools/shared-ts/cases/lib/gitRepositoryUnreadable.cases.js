import { describe, expect, test } from "bun:test";
import { GIT_REPOSITORY_UNREADABLE, GitRepositoryUnreadableError } from "@/lib/gitRepositoryUnreadable";

describe("GitRepositoryUnreadableError", () => {
  test("code constant", () => {
    expect(GIT_REPOSITORY_UNREADABLE);
  });
  test("instance fields", () => {
    const error = new GitRepositoryUnreadableError("cannot read /repo");
    expect(error);
    expect([error.name, error.message, error.code]);
    expect(error instanceof Error);
    expect(error instanceof GitRepositoryUnreadableError);
  });
  test("empty and unicode messages", () => {
    expect(new GitRepositoryUnreadableError("").message);
    expect(new GitRepositoryUnreadableError("не вдалося \uD83D\uDE48").message);
  });
  test("throws as an error", () => {
    expect(() => {
      throw new GitRepositoryUnreadableError("x");
    }).toThrow();
  });
  test("String() form", () => {
    expect(String(new GitRepositoryUnreadableError("boom")));
  });
  test("own keys", () => {
    expect(Object.keys(new GitRepositoryUnreadableError("k")));
  });
});
