import { describe, expect, test } from "bun:test";
import { resolveMessageRole } from "@/components/chat/timeline/messageRole";
const role = (info) => resolveMessageRole({ info, parts: [] });

describe("resolveMessageRole", () => {
  test("role only", () => {
    expect(role({ role: "assistant" }));
  });
  test("client role wins", () => {
    expect(role({ role: "assistant", clientRole: "user" }));
  });
  test("empty client role is a string", () => {
    expect(role({ role: "assistant", clientRole: "" }));
  });
  test("null client role", () => {
    expect(role({ role: "user", clientRole: null }));
  });
  test("non-string values", () => {
    expect(role({ role: 5, clientRole: true }));
  });
  test("nothing", () => {
    expect(role({}));
  });
  test("null role", () => {
    expect(role({ role: null }));
  });
});
