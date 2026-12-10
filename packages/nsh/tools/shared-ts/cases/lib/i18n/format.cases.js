import { describe, expect, test } from "bun:test";
import { formatTemplate } from "@/lib/i18n/format";

describe("formatTemplate", () => {
  test("no params returns template", () => {
    expect(formatTemplate("Hello {name}"));
    expect(formatTemplate("Hello {name}", undefined));
  });
  test("empty template", () => {
    expect(formatTemplate("", { a: 1 }));
  });
  test("string param in LTR sentence", () => {
    expect(formatTemplate("Hello {name}!", { name: "Ada" }));
  });
  test("number and boolean params", () => {
    expect(formatTemplate("{count} files, done: {done}", { count: 3, done: true }));
    expect(formatTemplate("{n}", { n: 0 }));
    expect(formatTemplate("{n}", { n: -1.5 }));
    expect(formatTemplate("{b}", { b: false }));
  });
  test("missing, null and undefined keep the placeholder", () => {
    expect(formatTemplate("{a} {b} {c}", { b: null, c: undefined }));
  });
  test("key with spaces is trimmed", () => {
    expect(formatTemplate("Hi { name }", { name: "Bob" }));
  });
  test("repeated keys", () => {
    expect(formatTemplate("{x}-{x}-{x}", { x: "y" }));
  });
  test("nested and empty braces", () => {
    expect(formatTemplate("{{name}} {} {", { name: "N" }));
  });
  test("RTL text inserted in LTR sentence is isolated", () => {
    expect(formatTemplate("File {name} saved", { name: "שלום" }));
    expect(formatTemplate("File {name} saved", { name: "مرحبا" }));
  });
  test("LTR text in RTL sentence is isolated", () => {
    expect(formatTemplate("קובץ {name} נשמר", { name: "report.txt" }));
  });
  test("number in RTL sentence is not isolated", () => {
    expect(formatTemplate("{count} קבצים", { count: 5 }));
  });
  test("string of digits in RTL sentence", () => {
    expect(formatTemplate("{count} קבצים", { count: "5" }));
  });
  test("unicode and emoji values", () => {
    expect(formatTemplate("Привіт, {name} {emoji}", { name: "Богдан", emoji: "\uD83D\uDE80" }));
  });
  test("value containing braces", () => {
    expect(formatTemplate("{a}", { a: "{b}", b: "no" }));
  });
  test("prototype-like key", () => {
    expect(formatTemplate("{toString}", { x: 1 }));
  });
});
