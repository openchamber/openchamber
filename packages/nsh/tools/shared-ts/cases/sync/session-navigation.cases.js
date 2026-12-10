import { describe, expect, test } from "bun:test";
import { openSessionFromToast, setSessionOpener } from "@/sync/session-navigation";

describe("session navigation", () => {
  test("no opener set", () => {
    expect(openSessionFromToast("s", "/a"));
  });
  test("opener receives calls until cleared", () => {
    const calls = [];
    setSessionOpener((id, dir) => {
      calls.push([id, dir]);
    });
    openSessionFromToast("s1", "/repo");
    openSessionFromToast("", "C:\\repo");
    setSessionOpener(null);
    openSessionFromToast("s2", "/after");
    expect(calls);
  });
  test("replacing the opener", () => {
    const calls = [];
    setSessionOpener((id) => {
      calls.push(`first:${id}`);
    });
    setSessionOpener((id) => {
      calls.push(`second:${id}`);
    });
    openSessionFromToast("x", "/d");
    setSessionOpener(null);
    expect(calls);
  });
});
