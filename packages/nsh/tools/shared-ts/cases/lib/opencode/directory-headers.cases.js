import { describe, expect, test } from "bun:test";
import { directoryHeaders, toOpenCodeDirectory } from "@/lib/opencode/directory-headers";

describe("toOpenCodeDirectory", () => {
  test("posix path unchanged", () => {
    expect(toOpenCodeDirectory("/home/u/repo"));
  });
  test("UNC path with forward slashes", () => {
    expect(toOpenCodeDirectory("//server/share/dir"));
  });
  test("triple slash is not UNC", () => {
    expect(toOpenCodeDirectory("///x/y"));
  });
  test("just two slashes", () => {
    expect(toOpenCodeDirectory("//"));
  });
  test("windows drive path unchanged", () => {
    expect(toOpenCodeDirectory("C:\\Users\\u"));
    expect(toOpenCodeDirectory("C:/Users/u"));
  });
  test("empty", () => {
    expect(toOpenCodeDirectory(""));
  });
});

describe("directoryHeaders", () => {
  test("null means global settings", () => {
    expect(directoryHeaders(null));
  });
  test("undefined and empty", () => {
    expect(directoryHeaders(undefined));
    expect(directoryHeaders());
    expect(directoryHeaders(""));
  });
  test("posix path is encoded", () => {
    expect(directoryHeaders("/home/u/my repo"));
  });
  test("windows path is encoded", () => {
    expect(directoryHeaders("C:\\Users\\u\\проєкт"));
  });
  test("UNC path is converted then encoded", () => {
    expect(directoryHeaders("//server/share/a b"));
  });
  test("special characters and emoji", () => {
    expect(directoryHeaders("/tmp/a&b?c=d#e%f/\uD83D\uDE80"));
  });
});
