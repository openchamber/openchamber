import { useLayoutEffect } from "react";

import { FinishedWorktreesSettings } from "@/components/sections/openchamber/FinishedWorktreesSettings";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  finishedWorktreesSettingsIds as ids,
  finishedWorktreesSettingsState,
} from "../../../src/ui/finished-worktrees-settings.states";

function tagControls(root: HTMLDivElement) {
  for (const id of [ids.section, ids.done, ids.merged]) {
    root.querySelector(`[data-settings-item="${id}"]`)?.setAttribute("data-testid", id);
  }
  root.querySelector(`[data-settings-item="${ids.done}"] [role="checkbox"]`)?.setAttribute("data-testid", ids.doneCheckbox);
  root.querySelector(`[data-settings-item="${ids.merged}"] [role="checkbox"]`)?.setAttribute("data-testid", ids.mergedCheckbox);
  const trigger = root.querySelector('button[data-slot="tooltip-trigger"]');
  trigger?.setAttribute("data-testid", ids.hint);
  const fixture = root.closest("#fixture");
  if (!trigger || !fixture) return;

  const tagTooltip = () => {
    const tooltip = document.querySelector('[data-slot="tooltip-content"]');
    if (!tooltip) return;
    tooltip.setAttribute("data-testid", ids.tooltip);
    let portal = tooltip;
    while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
      portal = portal.parentElement;
    }
    if (portal.parentElement === document.body) fixture.append(portal);
  };
  const observer = new MutationObserver(tagTooltip);
  observer.observe(document.body, { childList: true, subtree: true });
  observer.observe(trigger, { attributes: true, attributeFilter: ["aria-describedby"] });
  tagTooltip();
  return () => observer.disconnect();
}

function FinishedWorktreesSettingsFrame() {
  const { locale } = useI18n();
  const params = new URLSearchParams(location.search);
  const state = finishedWorktreesSettingsState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const { id, width, direction, worktreeArchiveOnDoneEnabled, mergedWorktreeCleanupEnabled } = state;

  useLayoutEffect(() => {
    useUIStore.setState({ worktreeArchiveOnDoneEnabled, mergedWorktreeCleanupEnabled });
  }, [worktreeArchiveOnDoneEnabled, mergedWorktreeCleanupEnabled]);
  useLayoutEffect(() => {
    if (useI18nStore.getState().locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);

  if (locale !== state.locale) return null;
  return (
    <div style={{ padding: "112px 16px 16px" }}>
      <div ref={(node) => node ? tagControls(node) : undefined} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
        <FinishedWorktreesSettings />
      </div>
    </div>
  );
}

export function FinishedWorktreesSettingsFixture() {
  return (
    <I18nProvider>
      <FinishedWorktreesSettingsFrame />
    </I18nProvider>
  );
}
