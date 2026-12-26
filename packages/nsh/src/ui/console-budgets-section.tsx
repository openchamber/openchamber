import { Text, View } from "nsh";

import type { ConsoleBudget, ConsoleBudgets } from "@/types/quota";

import { clockStep } from "./clock";
import { SettingsSection } from "./settings-section";
import { UsageProgressBar } from "./usage-progress-bar";
import { currentIntlLocale, t } from "../lib/i18n";
import { ListFormat, NumberFormat } from "../lib/i18n/intl";

const SHOWN_MODEL_NAMES = 2;

const formatUsd = (amount: number): string => new NumberFormat(currentIntlLocale(), { style: "currency", currency: "USD" }).format(amount);

const formatList = (items: string[]): string => new ListFormat(currentIntlLocale(), { type: "conjunction" }).format(items);

const budgetLabel = (budget: ConsoleBudget): string => {
  const each = budget.perModel;
  const price = budget.inputPriceAtLeast === null ? null : formatUsd(budget.inputPriceAtLeast);
  switch (budget.kind) {
    case "all":
      return t("settings.usage.consoleBudgets.kind.all");
    case "vendors": {
      const vendors = formatList(budget.vendors);
      if (price !== null) {
        return each
          ? t("settings.usage.consoleBudgets.kind.vendorsPriceEach", { vendors, price })
          : t("settings.usage.consoleBudgets.kind.vendorsPrice", { vendors, price });
      }
      return each ? t("settings.usage.consoleBudgets.kind.vendorsEach", { vendors }) : t("settings.usage.consoleBudgets.kind.vendors", { vendors });
    }
    case "price":
      return each
        ? t("settings.usage.consoleBudgets.kind.priceEach", { price: price ?? "" })
        : t("settings.usage.consoleBudgets.kind.price", { price: price ?? "" });
    case "models": {
      const models = budget.models.slice(0, SHOWN_MODEL_NAMES).join(", ");
      const count = budget.models.length - SHOWN_MODEL_NAMES;
      if (count > 0) {
        return each
          ? t("settings.usage.consoleBudgets.kind.modelsEachMore", { models, count })
          : t("settings.usage.consoleBudgets.kind.modelsMore", { models, count });
      }
      return each ? t("settings.usage.consoleBudgets.kind.modelsEach", { models }) : models;
    }
    case "each":
      return t("settings.usage.consoleBudgets.kind.each");
  }
};

const sharingLabel = (budget: ConsoleBudget, workspace: string | null): string => {
  if (budget.sharing === "you") return t("settings.usage.consoleBudgets.sharing.you");
  if (budget.sharing === "group") return t("settings.usage.consoleBudgets.sharing.group");
  return workspace ? t("settings.usage.consoleBudgets.sharing.everyone", { workspace }) : t("settings.usage.consoleBudgets.sharing.everyoneWorkspace");
};

export type QuotaDisplay = {
  displayMode: "usage" | "remaining";
  resetDisplay: "absolute" | "relative";
};

export type ConsoleBudgetsSectionProps = {
  consoleBudgets: ConsoleBudgets;
  quotaDisplay?: QuotaDisplay;
  formatResetLabel?: (resetsAt: number) => string | null;
  formatResetDuration?: (resetsAt: number, now: number) => string | null;
  testID?: string;
};

function BudgetRow(props: { budget: ConsoleBudget; workspace: string | null; owner: ConsoleBudgetsSectionProps; last: boolean; testID?: string }) {
  const display = () => props.owner.quotaDisplay ?? { displayMode: "usage", resetDisplay: "absolute" };
  const relative = () => display().resetDisplay === "relative";
  const tick = clockStep(relative, "second");
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const resetText = () => {
    const budget = props.budget;
    void tick();
    const duration = relative() ? (props.owner.formatResetDuration?.(budget.resetsAt, Date.now()) ?? null) : null;
    if (duration) return t("settings.usage.card.resetsIn", { duration });
    const label = props.owner.formatResetLabel?.(budget.resetsAt) ?? null;
    return label ? t("settings.usage.card.resetsAt", { time: label }) : "";
  };
  const left = () => Math.max(0, props.budget.limit - props.budget.spent);
  const percent = () => display().displayMode === "remaining" ? 100 - props.budget.usedPercent : props.budget.usedPercent;
  return (
    <View testID={props.testID} class={props.last ? "py-3" : "border-b border-surface-subtle py-3"}>
      <View class="flex-row items-center justify-between gap-3">
        <View class="min-w-0 flex-1 flex-col">
          <Text testID={part("label")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
            {budgetLabel(props.budget)}
          </Text>
          <Text testID={part("sharing")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {sharingLabel(props.budget, props.workspace)}
          </Text>
        </View>
        <Text
          testID={part("left")}
          class={`shrink-0 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums ${props.budget.reached ? "text-status-error" : "text-foreground"}`}
        >
          {props.budget.reached ? t("settings.usage.consoleBudgets.reached") : t("settings.usage.consoleBudgets.left", { amount: formatUsd(left()) })}
        </Text>
      </View>
      <View class="mt-2.5">
        <UsageProgressBar testID={part("meter")} percent={percent()} tonePercent={props.budget.usedPercent} class="h-1.5" />
        <View class="mt-1 flex-row items-center justify-between gap-3">
          <Text testID={part("reset")} class="min-w-0 shrink text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {resetText()}
          </Text>
          <Text testID={part("spent")} class="min-w-0 shrink text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground tabular-nums">
            {t("settings.usage.consoleBudgets.spentOf", { spent: formatUsd(props.budget.spent), limit: formatUsd(props.budget.limit) })}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function ConsoleBudgetsSection(props: ConsoleBudgetsSectionProps) {
  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.usage.consoleBudgets.title")}
      description={
        props.consoleBudgets.workspace ? (
          <Text testID={props.testID ? `${props.testID}-workspace` : undefined}>{props.consoleBudgets.workspace}</Text>
        ) : undefined
      }
    >
      <View class="flex-col">
        <Each of={props.consoleBudgets.budgets} key={(budget) => budget.id}>
          {(budget) => (
            <BudgetRow
              testID={props.testID ? `${props.testID}-budget-${budget().id}` : undefined}
              budget={budget()}
              workspace={props.consoleBudgets.workspace}
              owner={props}
              last={budget().id === props.consoleBudgets.budgets.at(-1)?.id}
            />
          )}
        </Each>
      </View>
    </SettingsSection>
  );
}
