import { describe, expect, test } from "bun:test";
import { sessionMentionChip } from "@/lib/messages/sessionMentionChip";

describe("sessionMentionChip", () => {
  test("session", () => {
    expect(sessionMentionChip({ kind: "session", title: "Refactor auth" }));
  });
  test("session with a long title is not cut", () => {
    expect(sessionMentionChip({ kind: "session", title: "t".repeat(80) }));
  });
  test("session with empty title", () => {
    expect(sessionMentionChip({ kind: "session", title: "" }));
  });
  test("message with short excerpt", () => {
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "Chat", excerpt: "short quote" }));
  });
  test("excerpt at the limit", () => {
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "S", excerpt: "e".repeat(48) }));
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "S", excerpt: "e".repeat(49) }));
  });
  test("excerpt cut on whitespace", () => {
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "S", excerpt: `${"w".repeat(44)}     tail end of it` }));
  });
  test("empty excerpt", () => {
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "", excerpt: "" }));
  });
  test("unicode excerpt", () => {
    expect(sessionMentionChip({ kind: "session-message", sessionTitle: "Сесія", excerpt: "Цитата з повідомлення \uD83D\uDE42 ".repeat(4) }));
  });
});
