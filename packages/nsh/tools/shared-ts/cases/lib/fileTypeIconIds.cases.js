import { describe, expect, test } from "bun:test";
import { FILE_TYPE_ICON_IDS } from "@/lib/fileTypeIconIds";

describe("FILE_TYPE_ICON_IDS", () => {
  test("whole set", () => {
    expect(FILE_TYPE_ICON_IDS);
  });
  test("size", () => {
    expect(FILE_TYPE_ICON_IDS.size);
  });
  test("membership", () => {
    expect(["3d", "zip", "zip_light", "folder-export-open", "typescript", "nope", "", "ZIP"].map((id) => [id, FILE_TYPE_ICON_IDS.has(id)]));
  });
  test("first and last entries", () => {
    const all = [...FILE_TYPE_ICON_IDS];
    expect([all[0], all[all.length - 1]]);
  });
});
