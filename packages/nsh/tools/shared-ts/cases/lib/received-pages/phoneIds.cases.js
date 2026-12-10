import { describe, expect, test } from "bun:test";
import { isPhonePageId, parsePhonePageId, phonePageId } from "@/lib/received-pages/phoneIds";

describe("phonePageId", () => {
  test("ordinary ids", () => {
    expect(phonePageId("acc1", "share1"));
  });
  test("empty parts", () => {
    expect([phonePageId("", ""), phonePageId("a", ""), phonePageId("", "b")]);
  });
  test("ids with dots and unicode", () => {
    expect([phonePageId("a.b", "c"), phonePageId("акаунт", "\uD83D\uDE42")]);
  });
});

describe("isPhonePageId", () => {
  test("prefixed and not", () => {
    expect(["phone.a.b", "phone.", "phone", "Phone.a.b", "", "x.phone.a.b"].map(isPhonePageId));
  });
});

describe("parsePhonePageId", () => {
  test("round trip", () => {
    expect(parsePhonePageId(phonePageId("acc1", "share1")));
  });
  test("not a phone id", () => {
    expect([parsePhonePageId("page.a.b"), parsePhonePageId("")]);
  });
  test("wrong part count", () => {
    expect([parsePhonePageId("phone.a"), parsePhonePageId("phone.a.b.c"), parsePhonePageId("phone.")]);
  });
  test("empty parts", () => {
    expect([parsePhonePageId("phone..b"), parsePhonePageId("phone.a."), parsePhonePageId("phone..")]);
  });
  test("unicode parts", () => {
    expect(parsePhonePageId("phone.акаунт.\uD83D\uDE42"));
  });
});
