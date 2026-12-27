import { expect, test } from "nsh/test";

import { createMarkdownFileReferences } from "../../src/ui/markdown-file-references";

const references = (directory: string) => createMarkdownFileReferences({
  directory,
  isCurrent: () => true,
  routePath: (path) => path,
  checkFile: async () => "exists",
  findUniqueByName: async () => null,
  openFile: () => undefined,
});

test("a text opens a file on a network server only when the project is on that server", () => {
  const links = [
    "file:///%2Fevil.example/share/a.txt", "file:///%5Cevil.example/share/a.txt", "file:///%2F%2Fevil.example/share/a.txt",
    "file:///%2F%3F/UNC/evil.example/share/a.txt", "file://evil.example/share/a.txt", "%2F%2Fevil.example/share/a.txt",
  ];
  for (const directory of ["C:/repo", "/repo", "//nas/work/repo"]) {
    const { resolve } = references(directory);
    for (const purpose of ["probe", "click"] as const) {
      expect(links.filter((link) => resolve(link, purpose, "href"))).toEqual([]);
      expect(["//evil.example/share/a.txt", "\\\\evil.example\\share\\a.txt"].filter((path) => resolve(path, purpose, "path"))).toEqual([]);
    }
  }
  for (const link of ["file:////evil.example/share/a.txt", "file://///evil.example/share/a.txt"]) {
    expect(references("C:/repo").resolve(link, "click", "href")?.resolvedPath).toBe("/evil.example/share/a.txt");
  }
  const onServer = references("//nas/work/repo");
  expect(onServer.resolve("../../../evil.example/share/a.txt", "click", "path")).toBeNull();
  expect(onServer.resolve("src/a.txt", "click", "path")?.resolvedPath).toBe("//nas/work/repo/src/a.txt");
  expect(onServer.resolve("file:///%2FNAS/work/other/a.txt", "click", "href")?.resolvedPath).toBe("//NAS/work/other/a.txt");
  for (const path of ["//wsl$/Ubuntu/home/me/a.txt", "//wsl.localhost/Ubuntu/home/me/a.txt"]) {
    for (const directory of ["C:/repo", "//wsl$/Ubuntu/home/me"]) expect(references(directory).resolve(path, "click", "path")?.resolvedPath).toBe(path);
  }
  expect(references("C:/repo").resolve("//wsl$.evil.example/share/a.txt", "click", "path")).toBeNull();
  expect(references("C:/repo").resolve("file:///C:/repo/a.txt", "click", "href")?.resolvedPath).toBe("C:/repo/a.txt");
});
