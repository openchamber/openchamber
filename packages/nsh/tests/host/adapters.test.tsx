import "../../src/host/install";

import { expect, test } from "nsh/test";

import { buildEnv } from "@/lib/buildEnv";

test("Intl formats as the React app does (values Bun writes)", () => {
  expect(new Intl.NumberFormat("uk-UA").format(1234.5)).toBe("1 234,5");
  expect(new Intl.PluralRules("uk").select(3)).toBe("few");
  expect(new Intl.RelativeTimeFormat("uk", { numeric: "auto" }).format(-1, "day")).toBe("учора");
  expect(new Intl.ListFormat("uk").format(["a", "b", "c"])).toBe("a, b і c");
  expect(new Intl.DateTimeFormat("uk-UA", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }).format(Date.UTC(2026, 0, 2))).toBe("2 січ. 2026 р.");
  expect(() => new Intl.DateTimeFormat("uk-UA", { year: "numeric", month: "long", day: "numeric" })).toThrow("DATE_SKELETONS");
});

type Codec = { from(data: string, encoding: string): { toString(encoding?: string): string } };
// SAFETY: Node's and Bun's Buffer take "base64url", which NSH's declarations of Buffer leave out.
const codec = Buffer as Codec;

test("Intl constructors work without new, and a named time zone does not loop back into the adapter", () => {
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone.length).toBeGreaterThan(0);
  let failure = "";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", minute: "2-digit" }).format(0);
  } catch (error) {
    failure = String(error);
  }
  expect(failure).not.toMatch(/stack/i);
});

test("Buffer reads and writes base64url as Bun's does", () => {
  const encoded = codec.from("héllo/?>", "utf8").toString("base64url");
  expect(encoded).toBe("aMOpbGxvLz8-");
  expect(codec.from(encoded, "base64url").toString("utf8")).toBe("héllo/?>");
  expect(Buffer.from("aGk=", "base64").toString()).toBe("hi");
});

test("storage, navigator and the build environment exist for shared code", () => {
  localStorage.setItem("host-adapters.probe", "1");
  expect(localStorage.getItem("host-adapters.probe")).toBe("1");
  localStorage.removeItem("host-adapters.probe");
  expect(navigator.platform.length).toBeGreaterThan(0);
  expect(navigator.userAgent).toMatch(/^Mozilla\/5\.0 \(.+\) OpenChamberNSH\//);
  expect(buildEnv.DEV).toBe(false);
  expect(buildEnv.BASE_URL).toBe("/");
});
