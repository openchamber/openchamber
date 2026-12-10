import { describe, expect, test } from "nsh/test";

import { DROPDOWN_NAVIGATION_KEYS, nextNavigableItem } from "../../src/ui/dropdown-menu/dropdown-navigation";

const item = (name: string, level = 0, disabled = false) => ({ name, level, disabled: () => disabled });

describe("dropdown Ctrl+N/P navigation", () => {
  test("binds exactly Ctrl+N down and Ctrl+P up", () => {
    expect(DROPDOWN_NAVIGATION_KEYS).toEqual({ "ctrl+n": "down", "ctrl+p": "up" });
  });

  test("with nothing highlighted, down goes to the first enabled item and up to the last", () => {
    const items = [item("a", 0, true), item("b"), item("c"), item("d", 0, true)];
    expect(nextNavigableItem(items, null, "down", 0)?.name).toBe("b");
    expect(nextNavigableItem(items, null, "up", 0)?.name).toBe("c");
  });

  test("steps once past disabled items and wraps at the ends", () => {
    const items = [item("a"), item("b", 0, true), item("c")];
    expect(nextNavigableItem(items, items[0], "down", 0)?.name).toBe("c");
    expect(nextNavigableItem(items, items[2], "down", 0)?.name).toBe("a");
    expect(nextNavigableItem(items, items[0], "up", 0)?.name).toBe("c");
  });

  test("stays in the level of the highlighted item", () => {
    const items = [item("a"), item("sub-1", 1), item("sub-2", 1), item("b")];
    expect(nextNavigableItem(items, items[2], "down", 0)?.name).toBe("sub-1");
    expect(nextNavigableItem(items, items[0], "down", 0)?.name).toBe("b");
  });

  test("moves nowhere when every item is disabled", () => {
    expect(nextNavigableItem([item("a", 0, true)], null, "down", 0)).toBe(null);
  });
});
