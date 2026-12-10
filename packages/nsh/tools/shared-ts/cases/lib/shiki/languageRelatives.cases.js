import { describe, expect, test } from "bun:test";
import { LANGUAGE_RELATIVES } from "@/lib/shiki/languageRelatives";

describe("LANGUAGE_RELATIVES", () => {
  test("table", () => {
    expect(LANGUAGE_RELATIVES);
  });
  test("size", () => {
    expect(LANGUAGE_RELATIVES.size);
  });
  test("lookups", () => {
    expect(["blade", "actionscript-3", "vue-vine", "typescript", "", "Blade", "constructor"].map((id) => LANGUAGE_RELATIVES.get(id) ?? null));
  });
});
