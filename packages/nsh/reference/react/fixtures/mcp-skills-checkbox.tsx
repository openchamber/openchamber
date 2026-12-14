import { useEffect, useLayoutEffect } from "react";
import { z } from "zod";

import { McpSkillsCheckbox } from "@/components/sections/skills/McpSkillsCheckbox";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import {
  mcpSkillsCheckboxFixtureLocale,
  mcpSkillsCheckboxStates,
  type McpSkillsCheckboxState,
} from "../../../src/ui/mcp-skills-checkbox.states";

const configPath = "/api/config/skill-mcp";
const configSchema = z.object({ enabled: z.boolean() });

function directoryFor({ id }: McpSkillsCheckboxState) {
  return `/nodes/123456789abc/${id}`;
}

function installConfigFixture() {
  const originalFetch = window.fetch;
  const settings = new Map(mcpSkillsCheckboxStates.map((state) => [
    encodeURIComponent(directoryFor(state)),
    { enabled: state.enabled, failure: state.failure },
  ]));
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname !== configPath) return originalFetch.call(window, input, init);

    const directory = new Headers(init?.headers).get("x-opencode-directory");
    const setting = settings.get(directory ?? "");
    if (!setting) return new Response(null, { status: 404 });

    if (init?.method === "PUT") {
      if (setting.failure === "write") return new Response(null, { status: 500 });
      const request = new Request(url, init);
      const payload = configSchema.safeParse(await request.json());
      if (!payload.success) return new Response(null, { status: 400 });
      setting.enabled = payload.data.enabled;
      return Response.json({ enabled: setting.enabled });
    }

    if (setting.failure === "read") return new Response(null, { status: 500 });
    if (setting.enabled === null) return new Promise<Response>(() => {});
    return Response.json({ enabled: setting.enabled });
  };
  return () => { window.fetch = originalFetch; };
}

function tagControls(root: HTMLElement) {
  for (const { id } of mcpSkillsCheckboxStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] [data-settings-item="skills.mcp"]`);
    row?.setAttribute("data-testid", id);
    const checkbox = row?.querySelector('[role="checkbox"]');
    checkbox?.setAttribute("data-testid", `${id}-checkbox`);
    const mark = checkbox?.querySelector("svg");
    if (checkbox?.getAttribute("aria-checked") === "true") mark?.setAttribute("data-testid", `${id}-checkbox-mark`);
    else mark?.removeAttribute("data-testid");

    const info = row?.querySelector("button");
    info?.setAttribute("data-testid", `${id}-info`);
    if (info?.getAttribute("aria-expanded") !== "true") {
      root.querySelector(`[data-testid="${id}-info-tooltip"]`)?.removeAttribute("data-testid");
      continue;
    }
    const describedBy = info.getAttribute("aria-describedby");
    const popup = (describedBy && document.getElementById(describedBy)?.closest('[data-slot="tooltip-content"]'))
      || document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
    if (!popup) continue;
    popup.setAttribute("data-testid", `${id}-info-tooltip`);
    let portal = popup;
    while (portal.parentElement && portal.parentElement !== document.body) portal = portal.parentElement;
    if (!root.contains(popup) && portal.parentElement === document.body) root.append(portal);
  }
}

function CheckboxFrames() {
  useLayoutEffect(() => {
    const restoreFetch = installConfigFixture();
    const root = document.getElementById("fixture");
    const originalDirection = document.body.dir;
    document.body.dir = "ltr";
    const refresh = () => { if (root) tagControls(root); };
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-checked", "aria-describedby", "aria-expanded"],
    });
    refresh();
    return () => {
      restoreFetch();
      observer.disconnect();
      document.body.dir = originalDirection;
    };
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {mcpSkillsCheckboxStates.map((state) => (
        <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
          <SettingsDirectoryContext.Provider value={directoryFor(state)}>
            <McpSkillsCheckbox onChanged={() => undefined} />
          </SettingsDirectoryContext.Provider>
        </div>
      ))}
    </div>
  );
}

export function McpSkillsCheckboxFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => { void useI18nStore.getState().setLocale(mcpSkillsCheckboxFixtureLocale); }, []);
  if (locale !== mcpSkillsCheckboxFixtureLocale) return null;

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <CheckboxFrames />
      </TooltipProvider>
    </I18nProvider>
  );
}
