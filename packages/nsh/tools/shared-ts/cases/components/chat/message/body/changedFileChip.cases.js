import { describe, expect, test } from "bun:test";
import {
  CHANGED_FILE_CHIP_BUTTON_CLASS_NAME,
  CHANGED_FILE_CHIP_CLASS_NAME,
  CHANGED_FILE_CHIP_HOVER_CLASS_NAME,
  CHANGED_FILE_CHIP_LIMIT,
  CHANGED_FILE_CHIP_STYLE,
  getDisplayFileName
} from "@/components/chat/message/body/changedFileChip";

describe("constants", () => {
  test("values", () => {
    expect(CHANGED_FILE_CHIP_CLASS_NAME);
    expect(CHANGED_FILE_CHIP_HOVER_CLASS_NAME);
    expect(CHANGED_FILE_CHIP_STYLE);
    expect(CHANGED_FILE_CHIP_BUTTON_CLASS_NAME);
    expect(CHANGED_FILE_CHIP_LIMIT);
  });
});

describe("getDisplayFileName", () => {
  for (const file of ["", "file.ts", "src/a/b.tsx", "/abs/path/x.md", "dir/", "C:\\Users\\me\\doc.txt", "\\\\server\\share\\f", "///", "/", "a//b", "папка/файл \uD83D\uDE42.ts", " spaced name .js"]) {
    test(JSON.stringify(file), () => {
      expect(getDisplayFileName(file));
    });
  }
});
