import { describe, expect, test } from "bun:test";
import { dropdownMenuItemClass, dropdownMenuPopupClass, dropdownMenuScrollClass, dropdownMenuSeparatorClass, dropdownMenuSubTriggerClass } from "@/components/ui/dropdown-menu.styles";

describe("dropdown menu classes", () => {
  test("popup", () => {
    expect(dropdownMenuPopupClass);
  });
  test("scroll", () => {
    expect(dropdownMenuScrollClass);
  });
  test("item", () => {
    expect(dropdownMenuItemClass);
  });
  test("sub trigger", () => {
    expect(dropdownMenuSubTriggerClass);
  });
  test("separator", () => {
    expect(dropdownMenuSeparatorClass);
  });
});
