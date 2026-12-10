import { describe, expect, test } from "bun:test";
import { mobileSessionTitleClass } from "@/apps/mobileSessionTitle";
const none = { hasPermission: false, hasForm: false };

describe("mobileSessionTitleClass", () => {
  test("active", () => {
    expect(mobileSessionTitleClass({ active: true, unread: true, running: true, pending: none }));
  });
  test("active repeat", () => {
    expect(mobileSessionTitleClass({ active: true, repeat: true, unread: false, running: false, pending: none }));
  });
  test("active repeat false explicit", () => {
    expect(mobileSessionTitleClass({ active: true, repeat: false, unread: false, running: false, pending: { hasPermission: true, hasForm: true } }));
  });
  test("unread", () => {
    expect(mobileSessionTitleClass({ active: false, unread: true, running: false, pending: none }));
  });
  test("pending permission", () => {
    expect(mobileSessionTitleClass({ active: false, unread: false, running: true, pending: { hasPermission: true, hasForm: false } }));
  });
  test("pending form", () => {
    expect(mobileSessionTitleClass({ active: false, unread: false, running: false, pending: { hasPermission: false, hasForm: true } }));
  });
  test("running", () => {
    expect(mobileSessionTitleClass({ active: false, unread: false, running: true, pending: none }));
  });
  test("at rest", () => {
    expect(mobileSessionTitleClass({ active: false, repeat: true, unread: false, running: false, pending: none }));
  });
});
