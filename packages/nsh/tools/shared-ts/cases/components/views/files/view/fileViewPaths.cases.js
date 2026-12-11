import { describe, expect, test } from "bun:test";
import { sortNodes } from "@/components/views/files/view/fileViewPaths";

// String.prototype.localeCompare as packages/ui calls it: `a.localeCompare(b)`
// and `a.localeCompare(b, undefined, { sensitivity: "base" })`, which must
// agree with Bun's ICU. Under NSH the method is the runtime's
// (patches/nsh-js-locale-compare-hook.patch) on openchamber-native's
// platform collator; without that patch in patches/nsh/series and the ext's
// `locale-compare-hook` feature, QuickJS compares code units and these
// cases differ. Mixed scripts take an explicit locale, since
// the default one may differ between the two runtimes.

const names = [
  "b", "B", "a", "A", "á", "Á", "z", "Z", "x", "_x", "-x", ".x", "~x", "a-b", "ab", "a_b", "a.b", "aB", "Ab", "résumé", "resume", "Resume", "é", "é",
  "file1", "file10", "file2", "File2", "file02", "v1.10.0", "v1.9.0", "1", "10", "2",
  ".git", ".github", "_build", "-tmp", "node_modules", "Node_Modules", "src", "src-tauri", "src_old", "src.old", "README.md", "readme.md", "#notes", "@scope", "(copy)",
];
const scripts = ["ґрунт", "Ґанок", "гора", "єнот", "Їжак", "іній", "йод", "Яблуко", "中文", "汉字", "あいう", "한국어", "مرحبا", "أحمد", "احمد", "file", "File", "_file"];

const errorName = (run) => {
  try {
    run();
    return "none";
  } catch (error) {
    return error.name;
  }
};

describe("localeCompare", () => {
  test("default, default locale", () => {
    expect([...names].sort((a, b) => a.localeCompare(b)));
  });
  test("sensitivity base, default locale", () => {
    expect([...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })));
  });
  test("explicit locales", () => {
    for (const locale of ["en-US", "uk-UA", "ar", "zh"]) {
      expect([...scripts].sort((a, b) => a.localeCompare(b, locale)));
      expect([...scripts].sort((a, b) => a.localeCompare(b, locale, { sensitivity: "base" })));
    }
  });
  test("results are -1, 0 or 1", () => {
    const pairs = [["a", "B"], ["B", "a"], ["a", "A"], ["a", "a"], ["_x", "a"], ["file10", "file2"], ["é", "é"], ["ґ", "д"]];
    expect(pairs.map(([x, y]) => [x.localeCompare(y), x.localeCompare(y, undefined, { sensitivity: "base" })]));
  });
  test("arguments become strings", () => {
    expect(["a".localeCompare(), "undefined".localeCompare(), "null".localeCompare(null), "10".localeCompare(9)]);
    expect(errorName(() => "a".localeCompare("b", undefined, { sensitivity: "loose" })));
  });
});

describe("sortNodes", () => {
  test("directories first, then by localeCompare", () => {
    const nodes = names.map((name, index) => ({ name, path: `/p/${index}`, type: index % 3 === 0 ? "directory" : "file" }));
    expect(sortNodes(nodes).map((node) => node.name));
  });
});
