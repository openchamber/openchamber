import { describe, expect, test } from "nsh/test";

import { imageFolderOf, imageNeighborsIn } from "../../../../../../src/ported/components/views/files/view/useFileImageNavigation";

const ENTRIES = [
  { name: "a.png", path: "/p/a.png", type: "file" as const },
  { name: "logo.svg", path: "/p/logo.svg", type: "file" as const },
];
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const svg = { visible: true, selectedPath: "/p/logo.svg", isSelectedImage: true, isSvgSource: true, parentOf };

describe("useFileImageNavigation", () => {
  test("an SVG kept as source in the docked view has no arrows there: its folder is not read", () => {
    expect(imageFolderOf({ ...svg, fullscreenOpen: false })).toBe("");
  });

  test("the full-window viewer steps on and off an SVG kept as source", () => {
    expect(imageFolderOf({ ...svg, fullscreenOpen: true })).toBe("/p");
    const opened: string[] = [];
    const neighbors = imageNeighborsIn(ENTRIES, "/p/logo.svg", (node) => opened.push(node.path));
    expect(neighbors?.next.name).toBe("a.png");
    expect(neighbors?.previous.name).toBe("a.png");
    neighbors?.next.open();
    expect(opened).toEqual(["/p/a.png"]);
  });

  test("a hidden view or a file that is not an image reads no folder", () => {
    expect(imageFolderOf({ ...svg, isSvgSource: false, fullscreenOpen: false, visible: false })).toBe("");
    expect(imageFolderOf({ ...svg, isSvgSource: false, isSelectedImage: false, fullscreenOpen: false })).toBe("");
  });
});
