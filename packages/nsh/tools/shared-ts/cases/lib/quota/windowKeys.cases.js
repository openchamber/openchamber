import { describe, expect, test } from "bun:test";
import { openRouterSpendSelection } from "@/lib/quota/windowKeys";
const w = (value) => value;

describe("openRouterSpendSelection", () => {
  test("other provider", () => {
    expect(openRouterSpendSelection("anthropic", w({ monthly_total: { usedPercent: null } })));
  });
  test("provider id is trimmed and lowercased", () => {
    expect(openRouterSpendSelection("  OpenRouter ", w({ monthly_total: { usedPercent: null, value: { kind: "spend", spent: 3, limit: null } } })));
  });
  test("no monthly total", () => {
    expect(openRouterSpendSelection("openrouter", w({})));
    expect(openRouterSpendSelection("openrouter", w({ daily: { usedPercent: 10 } })));
  });
  test("total with known spend", () => {
    expect(openRouterSpendSelection("openrouter", w({
      monthly_total: { usedPercent: null, value: { kind: "spend", spent: 12.5, limit: null } },
      key_a: { usedPercent: 40 },
      key_b: { usedPercent: null, value: { kind: "spend", spent: 1, limit: null } }
    })));
  });
  test("total spend unknown, another window readable", () => {
    expect(openRouterSpendSelection("openrouter", w({
      monthly_total: { usedPercent: null, value: { kind: "spend", spent: null, limit: null } },
      key_a: { usedPercent: null, value: { kind: "requests" } },
      key_b: { usedPercent: null, value: { kind: "spend", spent: 7, limit: 20 } },
      key_c: { usedPercent: null, value: { kind: "spend", spent: 9, limit: null } }
    })));
  });
  test("total spend unknown, nothing readable", () => {
    expect(openRouterSpendSelection("openrouter", w({
      monthly_total: { usedPercent: 5 },
      key_a: { usedPercent: null, value: { kind: "spend", spent: null, limit: 10 } }
    })));
  });
  test("cap detection branches", () => {
    expect(openRouterSpendSelection("openrouter", w({
      monthly_total: { usedPercent: null },
      by_percent: { usedPercent: 0 },
      by_label: { usedPercent: null, valueLabel: "$5 / $10" },
      empty_label: { usedPercent: null, valueLabel: "" },
      null_label: { usedPercent: null, valueLabel: null },
      spend_limit: { usedPercent: null, value: { kind: "spend", spent: null, limit: 0 } },
      spend_no_limit: { usedPercent: null, value: { kind: "spend", spent: 1, limit: null } },
      requests: { usedPercent: null, value: { kind: "requests" } }
    })));
  });
  test("only the total", () => {
    expect(openRouterSpendSelection("openrouter", w({ monthly_total: { usedPercent: 50 } })));
  });
});
