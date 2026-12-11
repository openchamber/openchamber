import { describe, expect, test } from "bun:test";
import { isDirectoryReadError, shouldIgnoreEntryName, shouldIgnorePath } from "@/components/views/files/view/fileViewEntries";

describe("shouldIgnoreEntryName", () => {
  test("only node_modules by exact name", () => {
    expect(["node_modules", "Node_Modules", "node_modules ", "src", ""].map(shouldIgnoreEntryName));
  });
});

describe("shouldIgnorePath", () => {
  test("node_modules as the path, its end or a segment", () => {
    expect([
      "node_modules",
      "/repo/node_modules",
      "/repo/node_modules/",
      "/repo/node_modules/pkg/index.js",
      "C:\\repo\\node_modules\\pkg",
    ].map(shouldIgnorePath));
  });
  test("names that only contain node_modules", () => {
    expect(["/repo/node_modules_backup", "/repo/my-node_modules", "node_modules2/x", "/repo/src", ""].map(shouldIgnorePath));
  });
});

describe("isDirectoryReadError", () => {
  test("Error messages", () => {
    expect([
      new Error("EISDIR: illegal operation on a directory, read"),
      new Error("Path Is A Directory"),
      new TypeError("eisdir"),
      new Error("ENOENT: no such file"),
      new Error(""),
    ].map(isDirectoryReadError));
  });
  test("non-Error values", () => {
    expect(["is a directory", "EISDIR", "not found", null, undefined, 0, { message: "is a directory" }].map(isDirectoryReadError));
  });
});
