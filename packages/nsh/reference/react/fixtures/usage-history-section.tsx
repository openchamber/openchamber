import { TooltipProvider } from "@/components/ui/tooltip";
import { UsageHistorySection } from "@/components/views/usage/UsageHistorySection";
import { useUsageHistoryStore } from "@/components/views/usage/usageHistoryStore";
import { I18nProvider } from "@/lib/i18n";

import {
  usageHistoryFixture,
  usageHistoryProjectLabels,
  usageHistorySectionStates,
} from "../../../src/ui/usage-history-section.states";
import { Tagger } from "./tag";

const formats = {
  integer: new Intl.NumberFormat("en-US"),
  compact: new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
  decimal: new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }),
  percent: new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }),
  cost: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }),
  costCompact: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }),
  day: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
  milliseconds: new Intl.NumberFormat("en-US", { style: "unit", unit: "millisecond", unitDisplay: "short", maximumFractionDigits: 0 }),
  seconds: new Intl.NumberFormat("en-US", { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 1 }),
  wholeSeconds: new Intl.NumberFormat("en-US", { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 0 }),
  minutes: new Intl.NumberFormat("en-US", { style: "unit", unit: "minute", unitDisplay: "short", maximumFractionDigits: 0 }),
};

let seeded = false;

function seed() {
  if (seeded) return;
  seeded = true;
  useUsageHistoryStore.setState({ entry: { history: usageHistoryFixture, loading: false, syncing: false, error: null } });
}

function tagParts(fixture: HTMLElement) {
  for (const { id } of usageHistorySectionStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const card = root.querySelector("div.border-edge.rounded-lg");
    card?.setAttribute("data-testid", `${id}-card`);
    const totals = card?.querySelector("dl");
    totals?.setAttribute("data-testid", `${id}-totals`);
    Array.from(totals?.children ?? []).forEach((item, index) => item.setAttribute("data-testid", `${id}-totals-${index}`));
    const chart = card?.querySelector(':scope > div[dir="ltr"]');
    chart?.setAttribute("data-testid", `${id}-chart`);
    const bars = chart?.querySelector('[role="group"]');
    bars?.setAttribute("data-testid", `${id}-chart-bars`);
    Array.from(bars?.children ?? []).filter((child) => !child.classList.contains("oc-glass-tooltip")).forEach((bar, index) => {
      bar.setAttribute("data-testid", `${id}-chart-bar-${index}`);
      const fill = bar.firstElementChild;
      if (fill?.getAttribute("style")?.includes("height")) fill.setAttribute("data-testid", `${id}-chart-bar-${index}-fill`);
    });
    bars?.querySelector(".oc-glass-tooltip")?.setAttribute("data-testid", `${id}-chart-tooltip`);
    const days = chart?.querySelectorAll(":scope > div:last-child > div:last-child > span");
    days?.[0]?.setAttribute("data-testid", `${id}-chart-first-day`);
    days?.[1]?.setAttribute("data-testid", `${id}-chart-last-day`);
    const list = root.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-groups`);
    Array.from(list?.children ?? []).forEach((row, index) => {
      const rowID = `${id}-groups-${index}`;
      row.setAttribute("data-testid", rowID);
      const [label, provider] = Array.from(row.querySelectorAll(":scope > span.flex-1 > span"));
      label?.setAttribute("data-testid", `${rowID}-label`);
      provider?.setAttribute("data-testid", `${rowID}-provider`);
      row.querySelector("span.tabular-nums")?.setAttribute("data-testid", `${rowID}-value`);
      row.querySelector("span[tabindex]")?.setAttribute("data-testid", `${rowID}-hint`);
    });
    root.querySelector("p.py-6")?.setAttribute("data-testid", `${id}-empty`);
    root.querySelector("div.min-h-6")?.setAttribute("data-testid", `${id}-status`);
  }
}

export function UsageHistorySectionFixture() {
  seed();
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {usageHistorySectionStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <UsageHistorySection range={state.range} project={state.project} projectLabels={usageHistoryProjectLabels} formats={formats} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
