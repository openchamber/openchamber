import { useLayoutEffect, useRef, useState } from "react";

import { ProjectsFolderField } from "@/components/sections/machines/ProjectsFolderField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs, SettingsAPI, SettingsLoadResult } from "@/lib/api/types";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";
import { invalidateSettingsCache } from "@/lib/persistence";

import { projectsFolderFieldStates, projectsFolderFixtureLocale } from "../../../src/ui/projects-folder-field.states";
import type { ProjectsFolderFieldState } from "../../../src/ui/projects-folder-field.states";

const failedRead = new Error("Projects folder fixture: settings unavailable");

function installSettings({ value, loadFailed }: ProjectsFolderFieldState["props"]) {
  const settings: SettingsAPI = {
    load: () => value === undefined
      ? new Promise<SettingsLoadResult>(() => {})
      : Promise.resolve({ settings: { nodeProjectsRoot: value }, source: "web" }),
    save: async (changes) => changes,
  };
  let rejectRead = loadFailed;
  const apis = {
    get settings() {
      if (rejectRead) {
        rejectRead = false;
        throw failedRead;
      }
      return settings;
    },
  };
  invalidateSettingsCache();
  // SAFETY: the isolated field only reads the settings API from the registry.
  registerRuntimeAPIs(apis as RuntimeAPIs);
}

function FieldFrame({ state, onReady }: { state: ProjectsFolderFieldState; onReady: () => void }) {
  const { id, width, direction, props } = state;
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    installSettings(props);
  }, [props]);

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    let reported = false;
    const tag = () => {
      const field = root.querySelector("[data-settings-item]");
      const hint = field?.querySelector("button");
      const input = field?.querySelector("input");
      const error = field?.querySelector('[role="status"]');
      field?.setAttribute("data-testid", id);
      hint?.setAttribute("data-testid", `${id}-info`);
      input?.setAttribute("data-testid", `${id}-input`);
      error?.setAttribute("data-testid", `${id}-error`);
      if (!reported && (props.loadFailed ? error : input && !input.disabled && props.value !== undefined)) {
        reported = true;
        onReady();
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
    tag();
    return () => observer.disconnect();
  }, [id, onReady, props]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <ProjectsFolderField />
    </div>
  );
}

function Fields() {
  const i18n = useI18n();
  const [visible, setVisible] = useState(0);
  const advance = useRef(() => setVisible((count) => count + 1)).current;

  useLayoutEffect(() => {
    const previous = getRegisteredRuntimeAPIs();
    const ignoreDuplicateReadRejection = (event: PromiseRejectionEvent) => {
      if (event.reason === failedRead) event.preventDefault();
    };
    window.addEventListener("unhandledrejection", ignoreDuplicateReadRejection);

    const tagHint = () => {
      const trigger = document.querySelector<HTMLElement>('#fixture [data-testid$="-info"][aria-expanded="true"]');
      const popup = document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
      if (!trigger?.dataset.testid || !popup) return;
      popup.setAttribute("data-testid", `${trigger.dataset.testid}-popup`);
      const fixture = document.getElementById("fixture");
      const portal = popup.closest("body > *");
      if (fixture && portal && portal !== fixture) fixture.append(portal);
    };
    const observer = new MutationObserver(tagHint);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    advance();
    return () => {
      observer.disconnect();
      window.removeEventListener("unhandledrejection", ignoreDuplicateReadRejection);
      invalidateSettingsCache();
      registerRuntimeAPIs(previous);
    };
  }, [advance]);

  return (
    <I18nContext.Provider value={{
      ...i18n,
      locale: projectsFolderFixtureLocale,
      t: (key, params) => formatMessage(french, key, params),
    }}>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {projectsFolderFieldStates.slice(0, visible).map((state) => (
            <FieldFrame key={state.id} state={state} onReady={advance} />
          ))}
        </div>
      </TooltipProvider>
    </I18nContext.Provider>
  );
}

export function ProjectsFolderFieldFixture() {
  return <I18nProvider><Fields /></I18nProvider>;
}
