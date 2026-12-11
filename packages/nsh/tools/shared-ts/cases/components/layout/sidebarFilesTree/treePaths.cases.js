import { describe, expect, test } from "bun:test";
import {
  getDropTargetLabel,
  getParentPath,
  getRelativePath,
  getRootPrefix,
  isAbsolutePath,
  normalizePath,
  shouldIgnoreEntryName,
  shouldIgnorePath,
} from "@/components/layout/sidebarFilesTree/treePaths";

describe("getRootPrefix", () => {
  test("adds a trailing slash only when missing", () => {
    expect(["/repo", "/repo/", "/", "", "C:/work", "C:/"].map(getRootPrefix));
  });
});

describe("getRelativePath", () => {
  test("the root itself is '.'", () => {
    expect([
      getRelativePath("/repo", "/repo"),
      getRelativePath("/repo/", "/repo"),
      getRelativePath("/repo", "/repo/"),
      getRelativePath("C:\\work", "C:/work"),
    ]);
  });
  test("paths inside the root", () => {
    expect([
      getRelativePath("/repo", "/repo/src/index.ts"),
      getRelativePath("/repo/", "/repo/src"),
      getRelativePath("/repo", "/repo//src///deep/file.txt"),
      getRelativePath("C:\\work", "C:\\work\\a\\b.ts"),
    ]);
  });
  test("paths outside the root stay normalized absolute", () => {
    expect([
      getRelativePath("/repo", "/other/file.ts"),
      getRelativePath("/repo", "/repository/file.ts"),
      getRelativePath("/repo/src", "/repo"),
    ]);
  });
  test("an empty or slash-only root", () => {
    expect([
      getRelativePath("", "/repo/file.ts"),
      getRelativePath("", ""),
      getRelativePath("/", "/repo/file.ts"),
      getRelativePath("/", "/"),
    ]);
  });
});

describe("getDropTargetLabel", () => {
  test("a target inside the root is its relative path", () => {
    expect([
      getDropTargetLabel("/repo", "/repo/src"),
      getDropTargetLabel("/repo", "/repo/src/deep"),
      getDropTargetLabel("/repo", "/elsewhere/dir"),
    ]);
  });
  test("the root itself is its last segment", () => {
    expect([
      getDropTargetLabel("/home/me/repo", "/home/me/repo"),
      getDropTargetLabel("/home/me/repo/", "/home/me/repo"),
      getDropTargetLabel("C:\\work\\proj", "C:/work/proj"),
      getDropTargetLabel("/", "/"),
      getDropTargetLabel("", ""),
    ]);
  });
});

describe("ignored entries", () => {
  test("shouldIgnoreEntryName", () => {
    expect(["node_modules", "node_modules/", "Node_Modules", "src", ""].map(shouldIgnoreEntryName));
  });
  test("shouldIgnorePath", () => {
    expect([
      "node_modules",
      "/repo/node_modules",
      "/repo/node_modules/pkg/index.js",
      "repo\\node_modules\\pkg",
      "/repo/node_modules_backup",
      "/repo/my-node_modules",
      "/repo/src",
      "",
    ].map(shouldIgnorePath));
  });
});

describe("re-exported path helpers", () => {
  test("getParentPath", () => {
    expect(["/repo/src/a.ts", "/repo", "/", "C:/work", "C:/", "file.ts", ""].map(getParentPath));
  });
  test("isAbsolutePath", () => {
    expect(["/repo", "C:/work", "C:\\work", "relative/path", "", "//server/share"].map(isAbsolutePath));
  });
  test("normalizePath", () => {
    expect(["/repo//src/", "C:\\work\\a", "//server/share/x", "", "./a/../b"].map(normalizePath));
  });
});
