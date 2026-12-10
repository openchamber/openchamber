import { expect, test } from "bun:test";
import { formatDirectoryName, formatPathForDisplay } from "@/lib/directoryDisplay";

test("only a full home directory prefix is abbreviated", () => {
  expect(["/home/a/", "/home/a/repo/", "/home/ab", "/", null].map(path => formatPathForDisplay(path, "/home/a/")))
    .toEqual(["~", "~/repo", "/home/ab", "/", ""]);
});

test("directory labels retain the root and exact home", () => {
  expect(["/", "", "/home/a/", "/home/a/repo/"].map(path => formatDirectoryName(path, "/home/a")))
    .toEqual(["/", "/", "~", "repo"]);
});
