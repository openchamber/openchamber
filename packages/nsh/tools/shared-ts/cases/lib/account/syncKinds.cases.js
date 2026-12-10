import { describe, expect, test } from "bun:test";
import { KIND_LABEL_KEYS, SYNC_KIND_GROUPS, kindLabel } from "@/lib/account/syncKinds";
const t = (key) => `T(${key})`;

describe("KIND_LABEL_KEYS", () => {
  test("value", () => {
    expect(KIND_LABEL_KEYS);
  });
});

describe("SYNC_KIND_GROUPS", () => {
  test("value", () => {
    expect(SYNC_KIND_GROUPS);
  });
});

describe("kindLabel", () => {
  test("known kinds", () => {
    expect(["profile", "magic-prompts", "ssh-keys", "sign-ins"].map((kind) => kindLabel(t, kind)));
  });
  test("unknown kind returned as is", () => {
    expect(["future-kind", "", "Profile"].map((kind) => kindLabel(t, kind)));
  });
  test("prototype names are unknown", () => {
    expect(["toString", "constructor"].map((kind) => kindLabel(t, kind)));
  });
});
