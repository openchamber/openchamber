import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityChart } from "@/components/views/usage/ActivityChart";
import { I18nProvider } from "@/lib/i18n";

import { activityChartStates } from "../../../src/ui/activity-chart.states";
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

function tagParts(fixture: HTMLElement) {
  for (const { id } of activityChartStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const card = root.querySelector('div[dir="ltr"]');
    card?.setAttribute("data-testid", `${id}-card`);
    const bars = card?.querySelector('[role="group"]');
    bars?.setAttribute("data-testid", `${id}-bars`);
    Array.from(bars?.children ?? []).filter((child) => !child.classList.contains("oc-glass-tooltip")).forEach((bar, index) => {
      bar.setAttribute("data-testid", `${id}-bar-${index}`);
      bar.firstElementChild?.setAttribute("data-testid", `${id}-bar-${index}-fill`);
    });
    bars?.querySelector(".oc-glass-tooltip")?.setAttribute("data-testid", `${id}-tooltip`);
    const days = card?.querySelectorAll(":scope > div:last-child > div:last-child > span");
    days?.[0]?.setAttribute("data-testid", `${id}-first-day`);
    days?.[1]?.setAttribute("data-testid", `${id}-last-day`);
    root.querySelector("div.min-h-6")?.setAttribute("data-testid", `${id}-status`);
  }
}

export function ActivityChartFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {activityChartStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <ActivityChart stats={state.stats} timeZone="UTC" formats={formats} projectDirectory={null} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
