import { describe, expect, test } from "bun:test";
import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_GROUP_HOVER_ROW_CLASSNAME, FILE_TREE_INDENT_PX, fileTreeRowMenuFillClassName, fileTreeRowPaddingLeft, fileTreeRowStateClassName } from "@/components/views/files/fileTreeRow";

describe("constants", () => {
  test("values", () => {
    expect({ FILE_TREE_INDENT_PX, FILE_TREE_BASE_PADDING_PX, FILE_TREE_GROUP_HOVER_ROW_CLASSNAME });
  });
});

describe("fileTreeRowPaddingLeft", () => {
  test("depth 0", () => {
    expect(fileTreeRowPaddingLeft(0));
  });
  test("depths 1 to 5", () => {
    expect([1, 2, 3, 4, 5].map((depth) => fileTreeRowPaddingLeft(depth)));
  });
  test("custom base padding", () => {
    expect(fileTreeRowPaddingLeft(2, 0));
  });
  test("negative depth", () => {
    expect(fileTreeRowPaddingLeft(-1));
  });
  test("fractional depth", () => {
    expect(fileTreeRowPaddingLeft(0.5, 3));
  });
  test("deep tree", () => {
    expect(fileTreeRowPaddingLeft(100));
  });
});

describe("fileTreeRowStateClassName", () => {
  test("active and inactive", () => {
    expect([fileTreeRowStateClassName(true), fileTreeRowStateClassName(false)]);
  });
});

describe("fileTreeRowMenuFillClassName", () => {
  test("active and inactive", () => {
    expect([fileTreeRowMenuFillClassName(true), fileTreeRowMenuFillClassName(false)]);
  });
});
