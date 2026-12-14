import { describe, expect, test } from "nsh/test";

import { toNshKeystroke } from "../../../../../../src/ported/components/views/files/view/useFileKeybinds";

describe("file view shortcuts in NSH's keystroke spelling", () => {
  test("the default combos of the four file actions bind as written", () => {
    expect(toNshKeystroke("mod+s")).toBe("mod+s");
    expect(toNshKeystroke("mod+f")).toBe("mod+f");
    expect(toNshKeystroke("alt+g")).toBe("alt+g");
    expect(toNshKeystroke("mod+shift+o")).toBe("mod+shift+o");
  });

  test("packages/ui's named keys and the super modifier take NSH's names", () => {
    expect(toNshKeystroke("alt+arrowdown")).toBe("alt+down");
    expect(toNshKeystroke("mod+comma")).toBe("mod+,");
    expect(toNshKeystroke("super+period")).toBe("cmd+.");
  });

  test("an unassigned combo and a two-chord combo bind nothing", () => {
    expect(toNshKeystroke("")).toBeNull();
    expect(toNshKeystroke("mod+k f")).toBeNull();
  });
});
