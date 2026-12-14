import { useLayoutEffect, useState } from "react";

import { SidebarFooter } from "@/components/session/sidebar/shell/SidebarFooter";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import {
  longSettingsBinding,
  sidebarFooterContexts,
  sidebarFooterContextStates,
  sidebarFooterStates,
} from "../../../src/ui/sidebar-footer.states";
import type { SidebarFooterContext, SidebarFooterState } from "../../../src/ui/sidebar-footer.states";
import { Tag } from "./tag";

function useTagTooltips() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const bodyDirection = document.body.style.direction;
    document.body.style.direction = "ltr";
    const tag = () => {
      const trigger = fixture.querySelector<HTMLElement>('button[data-popup-open][data-testid^="sidebar-footer-"]');
      const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
      if (!trigger || !popup || !trigger.dataset.testid) return;
      popup.setAttribute("data-testid", `${trigger.dataset.testid}-tooltip`);
      popup.setAttribute("dir", getComputedStyle(trigger).direction);
      const portal = [...document.body.children].find((node) => node !== fixture && node.contains(popup));
      if (portal) fixture.append(portal);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-open", "data-popup-open"],
    });
    tag();
    return () => {
      observer.disconnect();
      document.body.style.direction = bodyDirection;
    };
  }, []);
}

export function SidebarFooterFixture() {
  const [mode, setMode] = useState<SidebarFooterContext | null>(null);
  const states: readonly SidebarFooterState[] = mode ? [sidebarFooterContextStates[mode]] : sidebarFooterStates;
  useTagTooltips();

  function select(next: SidebarFooterContext) {
    window.__OPENCHAMBER_ELECTRON__ = next === "desktop" || next === "remote" ? { runtime: "electron" } : undefined;
    window.__OPENCHAMBER_LOCAL_ORIGIN__ = next === "desktop" ? location.origin : undefined;
    useUIStore.setState({
      shortcutOverrides: next === "translated" ? { open_settings: longSettingsBinding }
        : next === "unassigned" ? { open_settings: UNASSIGNED_SHORTCUT } : {},
    });
    useI18nStore.setState(next === "translated" ? { locale: "ar", dictionary: ar } : { locale: "en", dictionary: en });
    setMode(next);
  }

  return (
    <I18nProvider>
      <TooltipProvider delay={400} closeDelay={0} timeout={300}>
        <div dir="ltr" className="bg-background text-foreground" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "56px 80px 16px" }}>
          {states.map(({ id, width, direction, props }) => (
            <div
              key={id}
              dir={direction}
              data-testid={`${id}-frame`}
              style={{ width }}
              ref={(frame) => {
                const buttons = frame?.querySelectorAll(":scope > span > div > button");
                const parts = [
                  ...(props.showRuntimeButtons !== false ? ["settings"] : []),
                  ...(props.showUpdateButton !== false ? ["update"] : []),
                  ...(mode === "desktop" ? ["instance"] : []),
                ];
                buttons?.forEach((button, index) => {
                  const part = parts[index];
                  if (!part) return;
                  button.setAttribute("data-testid", `${id}-${part}`);
                  if (part !== "instance") button.querySelector("svg")?.setAttribute("data-testid", `${id}-${part}-icon`);
                });
              }}
            >
              <Tag id={id}>
                <SidebarFooter {...props} onOpenSettings={() => undefined} onOpenUpdate={() => undefined} />
              </Tag>
            </div>
          ))}
          <div className="flex gap-1">
            {sidebarFooterContexts.map((next) => (
              <button
                key={next}
                type="button"
                data-testid={`sidebar-footer-select-${next}`}
                className="h-6 bg-interactive-hover px-2 text-[13px] leading-5"
                onClick={() => select(next)}
              >
                {next}
              </button>
            ))}
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
