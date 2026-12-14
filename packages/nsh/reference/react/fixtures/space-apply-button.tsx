import { useLayoutEffect, useState } from "react";

import { SpaceApplyButton } from "@/components/session/spaces/SpaceApplyButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import type { SpaceActionState } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import {
  spaceApplyButtonLocale,
  spaceApplyButtonOff,
  spaceApplyButtonStates,
  spaceApplyButtonVSCode,
} from "../../../src/ui/space-apply-button.states";
import type { SpaceApplyButtonState } from "../../../src/ui/space-apply-button.states";

function tagControls() {
  let openId: string | undefined;
  for (const frame of document.querySelectorAll<HTMLElement>("[data-space-apply]")) {
    const id = frame.dataset.spaceApply;
    const button = frame.querySelector("button");
    if (!id || !button) continue;
    button.setAttribute("data-testid", id);
    if (frame.querySelector("[data-slot='tooltip-trigger'][data-popup-open]")) openId = id;
  }
  for (const tip of document.querySelectorAll("[data-slot='tooltip-content']")) {
    if (openId && tip.hasAttribute("data-open")) tip.setAttribute("data-testid", `${openId}-tooltip`);
    else tip.removeAttribute("data-testid");
  }
}

function Fixture({ states, enabled, vscode = false }: {
  states: readonly SpaceApplyButtonState[];
  enabled: boolean;
  vscode?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const appliedSpace = useSpacesStore((state) => state.applyDialog);
  useLayoutEffect(() => {
    const previousUI = useUIStore.getState().isolatedSpacesEnabled;
    const previousSpaces = useSpacesStore.getState();
    const previousI18n = useI18nStore.getState();
    const runtimeKey = "__VSCODE_CONFIG__";
    const previousRuntime = Object.getOwnPropertyDescriptor(window, runtimeKey);
    if (vscode) Object.defineProperty(window, runtimeKey, { configurable: true, value: {} });
    const journey = new Map<string, SpaceEntry>();
    const actions = new Map<string, SpaceActionState>();
    for (const { props: { spaceId, directory }, entry, action } of states) {
      if (!spaceId) continue;
      if (entry) journey.set(spaceId, {
        id: spaceId,
        name: spaceId,
        placeId: "docker",
        machine: null,
        projectDirectory: "/workspace/project",
        projectFolder: { path: "/workspace/project", found: true },
        directory: directory ?? null,
        stoppedIdle: false,
        step: null,
        failure: null,
        network: null,
        grants: [],
        access: null,
        needsAccess: [],
        accessFailures: [],
        damage: null,
        setup: null,
        ...entry,
      });
      if (action) actions.set(spaceId, action);
    }
    useUIStore.setState({ isolatedSpacesEnabled: enabled });
    useSpacesStore.setState({ journey, actions, applyDialog: null });
    useI18nStore.setState({ locale: spaceApplyButtonLocale, dictionary: dict });
    setReady(true);
    return () => {
      useUIStore.setState({ isolatedSpacesEnabled: previousUI });
      useSpacesStore.setState(previousSpaces);
      useI18nStore.setState(previousI18n);
      if (vscode) {
        if (previousRuntime) Object.defineProperty(window, runtimeKey, previousRuntime);
        else Reflect.deleteProperty(window, runtimeKey);
      }
    };
  }, [enabled, states, vscode]);

  useLayoutEffect(() => {
    const observer = new MutationObserver(tagControls);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-open", "data-popup-open"],
    });
    tagControls();
    return () => observer.disconnect();
  }, [ready]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready ? states.map(({ id, width, direction, props }) => (
            <div
              key={id}
              dir={direction}
              data-space-apply={id}
              data-testid={`${id}-frame`}
              data-git-header-compact={props.compact ? "" : undefined}
              style={{ display: "flex", alignItems: "flex-start", position: "relative", minHeight: 28, width }}
            >
              <SpaceApplyButton directory={props.directory} />
              {props.spaceId && appliedSpace === props.spaceId
                ? <span data-testid={`${id}-requested`} style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 1, height: 1, pointerEvents: "none" }} />
                : null}
            </div>
          )) : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

export function SpaceApplyButtonFixture() {
  return <Fixture states={spaceApplyButtonStates} enabled />;
}

export function SpaceApplyButtonOffFixture() {
  return <Fixture states={[spaceApplyButtonOff]} enabled={false} />;
}

export function SpaceApplyButtonVSCodeFixture() {
  return <Fixture states={[spaceApplyButtonVSCode]} enabled vscode />;
}
