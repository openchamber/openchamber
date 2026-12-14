import type { ConsoleBudget, ConsoleBudgets } from "@/types/quota";

export const BUDGET_RESETS_AT = Date.UTC(2027, 0, 15, 9, 0);

const budget = (id: string, patch: Partial<ConsoleBudget>): ConsoleBudget => ({
  id,
  limit: 100,
  spent: 25,
  usedPercent: 25,
  reached: false,
  resetsAt: BUDGET_RESETS_AT,
  sharing: "you",
  perModel: false,
  kind: "all",
  vendors: [],
  models: [],
  inputPriceAtLeast: null,
  ...patch,
});

export const consoleBudgets: ConsoleBudgets = {
  workspace: "Acme Platform Team",
  budgets: [
    budget("all", {}),
    budget("vendors", { kind: "vendors", vendors: ["Anthropic", "OpenAI"], sharing: "everyone", spent: 80, usedPercent: 80 }),
    budget("vendors-price", { kind: "vendors", vendors: ["Google"], inputPriceAtLeast: 2.5, perModel: true, sharing: "group" }),
    budget("price", { kind: "price", inputPriceAtLeast: 10 }),
    budget("models", { kind: "models", models: ["claude-opus", "gpt-large", "gemini-ultra", "mistral-large"], perModel: true }),
    budget("models-two", { kind: "models", models: ["claude-opus", "gpt-large"] }),
    budget("reached", { kind: "each", spent: 120, usedPercent: 100, reached: true }),
  ],
};

export type ConsoleBudgetsSectionState = { id: string; width: number; direction: "ltr" | "rtl"; consoleBudgets: ConsoleBudgets };

export const consoleBudgetsSectionStates: readonly ConsoleBudgetsSectionState[] = [
  { id: "console-budgets-section-all", width: 560, direction: "ltr", consoleBudgets },
  { id: "console-budgets-section-no-workspace", width: 560, direction: "ltr", consoleBudgets: { workspace: null, budgets: [consoleBudgets.budgets[1]] } },
  { id: "console-budgets-section-narrow", width: 240, direction: "ltr", consoleBudgets: { workspace: "Acme Platform Team", budgets: consoleBudgets.budgets.slice(1, 3) } },
  { id: "console-budgets-section-rtl", width: 560, direction: "rtl", consoleBudgets: { workspace: "فريق المنصة", budgets: consoleBudgets.budgets.slice(0, 2) } },
];
