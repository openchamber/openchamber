import { describe, expect, test } from "bun:test";
import { deriveMessageRole } from "@/components/chat/message/messageRole";
const role = (info) => deriveMessageRole(info);

describe("deriveMessageRole", () => {
  test("server user", () => {
    expect(role({ role: "user" }));
  });
  test("server assistant", () => {
    expect(role({ role: "assistant" }));
  });
  test("client role user over assistant", () => {
    expect(role({ role: "assistant", clientRole: "user" }));
  });
  test("client role wins for non-user", () => {
    expect(role({ role: "assistant", clientRole: "system" }));
  });
  test("empty client role falls back", () => {
    expect(role({ role: "tool", clientRole: "" }));
  });
  test("user marker", () => {
    expect(role({ role: "assistant", userMessageMarker: true }));
  });
  test("user marker not true", () => {
    expect(role({ role: "assistant", userMessageMarker: "true" }));
  });
  test("origin user", () => {
    expect(role({ role: "assistant", origin: "user" }));
  });
  test("source user", () => {
    expect(role({ source: "user" }));
  });
  test("no role", () => {
    expect(role({}));
  });
  test("null and undefined", () => {
    expect(role(null));
    expect(role(undefined));
  });
  test("synthetic role", () => {
    expect(role({ role: "synthetic" }));
  });
});
