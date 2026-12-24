import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UsageStatsView } from "@/components/views/usage/UsageStatsView";
import { useUsageHistoryStore } from "@/components/views/usage/usageHistoryStore";
import { usageStatsKey, useUsageRangeStore, useUsageStatsStore } from "@/components/views/usage/usageStatsStore";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { createWebAPIs } from "../../../../web/src/api";

import {
  USAGE_STATS_VIEW_ID,
  usageStatsViewRange,
  usageStatsViewScenario,
  usageStatsViewScenarios,
} from "../../../src/ui/usage-stats-view.states";
import type { UsageStatsViewScenario } from "../../../src/ui/usage-stats-view.states";
import { Tagger } from "./tag";

function applyScenario(scenario: UsageStatsViewScenario) {
  const { range, entry, tools } = usageStatsViewScenario(scenario);
  const key = usageStatsKey(getRuntimeKey(), { range, projectDirectory: null });
  useUsageStatsStore.setState({
    entries: { [key]: entry },
    toolEntries: tools ? { [key]: tools } : {},
    load: () => Promise.resolve(),
    loadTools: () => Promise.resolve(),
  });
  useUsageRangeStore.setState({ range, lastCustom: usageStatsViewRange });
}

let seeded = false;

function seed() {
  if (seeded) return;
  seeded = true;
  useProjectsStore.setState({ projects: [] });
  useUsageHistoryStore.setState({ refresh: () => Promise.resolve() });
  applyScenario("report");
}

const tagSection = (content: Element, title: string, id: string) => {
  const heading = Array.from(content.querySelectorAll(":scope > section h2")).find((node) => node.textContent === title);
  const section = heading?.closest("section");
  if (!section) return null;
  section.setAttribute("data-testid", id);
  return section;
};

function makeTag(t: (key: string) => string) {
  return (fixture: HTMLElement) => {
    const root = fixture.querySelector('[data-testid="usage-view-frame"]')?.firstElementChild;
    if (!root) return;
    root.setAttribute("data-testid", USAGE_STATS_VIEW_ID);
    const id = (part: string) => `${USAGE_STATS_VIEW_ID}-${part}`;
    const content = root.querySelector(".mx-auto");
    if (!content) return;
    const header = content.firstElementChild;
    header?.querySelector(`button[aria-label="${t("usageStats.refresh.action")}"]`)?.setAttribute("data-testid", id("refresh"));
    header?.querySelector(".ms-auto > span")?.setAttribute("data-testid", id("updated"));
    [...(header?.querySelectorAll("button[aria-pressed]") ?? [])].at(-1)?.setAttribute("data-testid", id("custom-range"));
    header?.querySelector(`[aria-label="${t("usageStats.scope.label")}"]`)?.setAttribute("data-testid", id("scope"));
    for (const child of Array.from(content.children).slice(1)) {
      const role = child.getAttribute("role");
      if (role === "status") child.setAttribute("data-testid", id("loading"));
      else if (role === "alert") {
        child.setAttribute("data-testid", id("error"));
        child.querySelector("button")?.setAttribute("data-testid", id("retry"));
      } else if (child.classList.contains("py-16")) child.setAttribute("data-testid", id("empty"));
      else if (child.classList.contains("grid")) {
        child.setAttribute("data-testid", id("tiles"));
        const tiles = ["sessions", "prompts", "tokens", "cost", "active-days", "streak"];
        Array.from(child.children).forEach((tile, index) => tile.setAttribute("data-testid", id(`tile-${tiles[index]}`)));
      }
    }
    tagSection(content, t("usageStats.tokens.title"), id("composition"));
    tagSection(content, t("usageStats.efficiency.title"), id("efficiency"));
    const models = tagSection(content, t("usageStats.models.title"), id("models"));
    models?.querySelectorAll(":scope > ul > li").forEach((row, index) => row.setAttribute("data-testid", id(`models-row-${index}`)));
    const tools = tagSection(content, t("usageStats.tools.title"), id("tools"));
    tools?.querySelectorAll("ul > li").forEach((row, index) => row.setAttribute("data-testid", id(`tools-row-${index}`)));
    const toolsAlert = tools?.querySelector('[role="alert"]');
    toolsAlert?.querySelector("button")?.setAttribute("data-testid", id("tools-retry"));
    if (!toolsAlert) {
      const load = Array.from(tools?.querySelectorAll("button") ?? []).find((button) => button.textContent?.includes(t("usageStats.tools.load")));
      load?.setAttribute("data-testid", id("tools-load"));
    }
  };
}

function Frame() {
  const { t } = useI18n();
  const apply = useMemo(() => makeTag(t), [t]);
  return (
    <div style={{ width: 900, display: "flex", flexDirection: "column" }}>
      <Tagger apply={apply} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: 8 }}>
        {usageStatsViewScenarios.map((name) => (
          <Button key={name} data-testid={`usage-fixture-${name}`} variant="outline" size="xs" onClick={() => applyScenario(name)}>
            {name}
          </Button>
        ))}
      </div>
      <div data-testid="usage-view-frame" style={{ width: 900, height: 800 }}>
        <UsageStatsView />
      </div>
    </div>
  );
}

export function UsageStatsViewFixture() {
  seed();
  const [apis] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <RuntimeAPIProvider apis={apis}>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <Frame />
        </TooltipProvider>
      </RuntimeAPIProvider>
    </I18nProvider>
  );
}
