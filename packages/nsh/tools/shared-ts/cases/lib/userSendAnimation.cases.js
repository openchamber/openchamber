import { describe, expect, test } from "bun:test";
import {
  consumePendingUserSendAnimation,
  hasPendingUserSendAnimation,
  markPendingUserSendAnimation
} from "@/lib/userSendAnimation";

describe("user send animation", () => {
  test("unknown session", () => {
    expect([hasPendingUserSendAnimation("never"), consumePendingUserSendAnimation("never")]);
  });
  test("mark once then consume twice", () => {
    markPendingUserSendAnimation("s1");
    expect(hasPendingUserSendAnimation("s1"));
    expect(consumePendingUserSendAnimation("s1"));
    expect(hasPendingUserSendAnimation("s1"));
    expect(consumePendingUserSendAnimation("s1"));
  });
  test("mark three times", () => {
    markPendingUserSendAnimation("s2");
    markPendingUserSendAnimation("s2");
    markPendingUserSendAnimation("s2");
    const steps = [];
    for (let i = 0;i < 4; i += 1)
      steps.push([consumePendingUserSendAnimation("s2"), hasPendingUserSendAnimation("s2")]);
    expect(steps);
  });
  test("sessions are independent", () => {
    markPendingUserSendAnimation("a");
    expect([hasPendingUserSendAnimation("a"), hasPendingUserSendAnimation("b")]);
    expect([consumePendingUserSendAnimation("b"), consumePendingUserSendAnimation("a")]);
  });
  test("empty session id", () => {
    markPendingUserSendAnimation("");
    expect([hasPendingUserSendAnimation(""), consumePendingUserSendAnimation(""), hasPendingUserSendAnimation("")]);
  });
});
