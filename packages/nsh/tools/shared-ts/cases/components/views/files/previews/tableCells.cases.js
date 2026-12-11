import { describe, expect, test } from "bun:test";
import { sortedRowOrder } from "@/components/views/files/previews/tableCells";

// Intl.Collator as packages/ui constructs it (tableCells: numeric + base,
// TableArtifact: numeric) and the default, over names in many scripts. Under
// NSH it is src/host/collator.ts on the platform collator; the reference is
// Bun's ICU. Mixed scripts take an explicit locale, since the default one
// may differ between the two runtimes and reorders scripts (uk puts Cyrillic
// first). Full-width and ligature forms appear only under base sensitivity:
// Core Foundation counts them equal at variant, a documented difference.

const latin = [
  "b", "B", "a", "A", "á", "Á", "ä", "à", "z", "Z", "x", "_x", "-x", ".x", "~x", "a-b", "ab", "a_b", "a.b", "a b", "aB", "Ab",
  "résumé", "resume", "Resume", "RÉSUMÉ", "naïve", "naive", "é", "é", "Ő", "Æ", "æ", "ß", "ss", "", " ",
];
const numbers = ["file1", "file10", "file2", "File2", "file02", "file 2", "v1.10.0", "v1.9.0", "v1.9", "1", "10", "2", "02", "-1", "1.5", "1,5", "item-1", "item_1", "item1", "x100y", "x20y"];
const directories = [
  ".git", ".github", ".env", "_build", "-tmp", "node_modules", "Node_Modules", "packages", "Packages", "src", "src-tauri", "src_old", "src.old",
  "README.md", "readme.md", "a.config.ts", "a-config.ts", "a_config.ts", "10-final", "2-draft", "#notes", "@scope", "~backup", "$HOME", "(copy)", "[draft]",
];
const cyrillic = ["ґрунт", "Ґанок", "гора", "Гора", "дах", "єнот", "Євген", "ежа", "живіт", "іній", "Ірпінь", "їжак", "Їжак", "йод", "ий", "ія", "яблуко", "Яблуко", "ёж", "щука", "апостроф'я", "м’ята", "мята", "файл10", "файл2"];
const cjk = ["中文", "日本", "汉字", "漢字", "あいう", "アイウ", "한국어", "가나다", "一", "二", "三", "10個", "2個"];
const arabic = ["مرحبا", "عربي", "أحمد", "احمد", "إسلام", "ب", "ا", "٢", "١٠", "ملف2", "ملف10"];
const widths = ["ａ", "a", "Ａ", "ﬁle", "file", "ｱｲｳ", "アイウ", "①", "1"];
const mixed = [...latin, ...numbers, ...directories, ...cyrillic, ...cjk, ...arabic];

const sorted = (list, locales, options) => [...list].sort(new Intl.Collator(locales, options).compare);
const APP_OPTIONS = [undefined, { numeric: true }, { numeric: true, sensitivity: "base" }];
const errorName = (run) => {
  try {
    run();
    return "none";
  } catch (error) {
    return error.name;
  }
};

describe("Intl.Collator with packages/ui's options, default locale", () => {
  for (const options of APP_OPTIONS) {
    const label = JSON.stringify(options ?? {});
    test(`latin, accents and punctuation ${label}`, () => {
      expect(sorted(latin, undefined, options));
    });
    test(`digits and numeric runs ${label}`, () => {
      expect(sorted(numbers, undefined, options));
    });
    test(`directory names ${label}`, () => {
      expect(sorted(directories, undefined, options));
    });
  }
});

describe("Intl.Collator with explicit locales", () => {
  for (const locale of ["en-US", "uk-UA", "ar", "ja", "zh"]) {
    for (const options of APP_OPTIONS) {
      test(`${locale} mixed scripts ${JSON.stringify(options ?? {})}`, () => {
        expect(sorted(mixed, locale, options));
      });
    }
  }
  test("Ukrainian letters in uk-UA", () => {
    expect(sorted(cyrillic, "uk-UA"));
    expect(sorted(cyrillic, "uk-UA", { sensitivity: "base" }));
  });
  test("width and compatibility forms at base", () => {
    expect(sorted(widths, "en-US", { sensitivity: "base" }));
    expect(sorted(widths, "en-US", { numeric: true, sensitivity: "base" }));
  });
});

describe("Intl.Collator comparisons", () => {
  test("equal at base, ordered at variant", () => {
    const base = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" }).compare;
    const variant = new Intl.Collator("en-US").compare;
    const pairs = [["a", "A"], ["a", "á"], ["résumé", "Resume"], ["file02", "file2"], ["é", "é"], ["ґ", "Ґ"], ["", ""], ["a", "b"], ["file10", "file9"]];
    expect(pairs.map(([x, y]) => [base(x, y), variant(x, y)]));
  });
  test("arguments become strings", () => {
    const compare = new Intl.Collator("en-US").compare;
    expect([compare(undefined, null), compare(10, 9), compare(true, false), compare(), compare("a")]);
    expect(errorName(() => compare(Symbol("x"), "a")));
  });
  test("compare is one bound function of two arguments", () => {
    const collator = new Intl.Collator("en-US");
    expect([collator.compare === collator.compare, collator.compare.length, typeof collator.compare]);
  });
});

describe("Intl.Collator options and locales", () => {
  test("resolvedOptions", () => {
    expect(new Intl.Collator("uk-UA").resolvedOptions());
    expect(new Intl.Collator("uk-UA", { numeric: true }).resolvedOptions());
    expect(new Intl.Collator("uk-UA", { numeric: true, sensitivity: "base" }).resolvedOptions());
    expect(new Intl.Collator("en-US", { usage: "search", caseFirst: "upper", ignorePunctuation: false }).resolvedOptions());
    expect(new Intl.Collator(["en-US", "uk-UA"], { sensitivity: "accent" }).resolvedOptions().sensitivity);
  });
  test("called without new", () => {
    expect(Intl.Collator("en-US").compare("a", "B"));
    expect(Intl.Collator("en-US") instanceof Intl.Collator);
  });
  test("bad options and tags throw what a browser throws", () => {
    expect(errorName(() => new Intl.Collator("en-US", { sensitivity: "loose" })));
    expect(errorName(() => new Intl.Collator("en-US", { usage: "find" })));
    expect(errorName(() => new Intl.Collator("en-US", null)));
    expect(errorName(() => new Intl.Collator("not a tag")));
    expect(errorName(() => new Intl.Collator([5])));
    expect(errorName(() => new Intl.Collator("en-US", { numeric: "yes", sensitivity: undefined })));
  });
  test("supportedLocalesOf", () => {
    expect(Intl.Collator.supportedLocalesOf(["uk-UA", "en-US"]));
    expect(Intl.Collator.supportedLocalesOf("uk-ua"));
    expect(Intl.Collator.length);
  });
});

describe("sortedRowOrder", () => {
  test("text columns order by the numeric, base collator", () => {
    const rows = [...latin, ...numbers, ...directories].map((text) => [text]);
    expect(sortedRowOrder(rows, 0, "ascending", 0));
    expect(sortedRowOrder(rows, 0, "descending", 1));
  });
  test("Ukrainian names in mixed case", () => {
    const rows = ["Яблуко", "ґрунт", "Ґанок", "гора", "Гора", "єнот", "Їжак", "іній", "файл10", "Файл2", "файл1"].map((text) => [text]);
    expect(sortedRowOrder(rows, 0, "ascending", 0));
  });
});
