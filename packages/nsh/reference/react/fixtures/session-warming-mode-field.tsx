import { useCallback, useState } from "react";

import { SessionWarmingModeField } from "@/components/sections/openchamber/SessionWarmingModeField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";

import {
  SESSION_WARMING_FIELD_ID,
  SESSION_WARMING_FRAME,
  readWarmingFixtureConfig,
  warmingFixtureStates,
} from "../../../src/ui/session-warming-mode-field.states";
import type { WarmingFixtureState } from "../../../src/ui/session-warming-mode-field.states";
import { Tagger } from "./tag";

function seed(state: WarmingFixtureState) {
  const { status, enabled, minutes, locale } = state;
  if (locale) void useI18nStore.getState().setLocale(locale);
  opencodeClient.getConfig = () => readWarmingFixtureConfig(state);
  opencodeClient.clearConfigCache = () => undefined;
  useSessionWarmingStore.setState({
    status, enabled, minutes,
    setMode: async (mode) => useSessionWarmingStore.setState({ enabled: mode === "session" }),
    setMinutes: async (scope, minutes) => {
      if (scope === "session") useSessionWarmingStore.setState({ minutes });
    },
  });
  return null;
}

function tagParts(root: HTMLElement) {
  const field = root.querySelector(`[data-testid="${SESSION_WARMING_FIELD_ID}"]`);
  field?.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${SESSION_WARMING_FIELD_ID}-duration`);
  field?.querySelector('[role="group"]')?.querySelectorAll("button").forEach((button, index) => {
    button.setAttribute("data-testid", `${SESSION_WARMING_FIELD_ID}-${["off", "all", "session"][index]}`);
  });
  root.ownerDocument.querySelectorAll('[data-slot="select-item"]').forEach((item, index) => {
    item.setAttribute("data-testid", `${SESSION_WARMING_FIELD_ID}-duration-item-${[30, 60, 120, 180][index]}`);
  });
}

function Fixture({ state }: { state: WarmingFixtureState }) {
  useState(() => seed(state));
  const apply = useCallback(tagParts, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div data-testid={`${SESSION_WARMING_FIELD_ID}-frame`} style={{ width: state.width ?? SESSION_WARMING_FRAME.width }}>
            <div data-testid={SESSION_WARMING_FIELD_ID} className="@container flex flex-col">
              <SessionWarmingModeField />
            </div>
          </div>
          <Tagger apply={apply} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

export const sessionWarmingModeFieldFixtures = Object.entries(warmingFixtureStates).map(
  ([id, state]): [string, () => ReturnType<typeof Fixture>] => [id, () => <Fixture state={state} />],
);
