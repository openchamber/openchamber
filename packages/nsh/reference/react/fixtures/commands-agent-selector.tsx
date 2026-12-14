import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { AgentSelector } from "@/components/sections/commands/AgentSelector";
import { useI18nStore } from "@/lib/i18n";
import { setWorktreeBootstrapState } from "@/lib/worktrees/worktreeBootstrap";
import { filterVisibleAgents } from "@/stores/useAgentsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  activeDirectory,
  agentSelectorStates,
  defaultStateID,
  deviceSwitchID,
  selectorFixtureStates,
  standardAgents,
} from "../../../src/ui/commands-agent-selector.states";
import type { AgentSelectorState } from "../../../src/ui/commands-agent-selector.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

function tagOptions(root: Element, state: AgentSelectorState, selector: string) {
  const names = ["", ...filterVisibleAgents(state.agents).filter((agent) => state.filter?.(agent) ?? true).map((agent) => agent.name)];
  root.querySelectorAll(selector).forEach((row, index) => {
    const name = names[index];
    if (name === undefined) return;
    const id = `${state.id}-${name ? `agent-${name}` : "none"}`;
    row.setAttribute("data-testid", id);
    if (state.mobile) row.parentElement?.setAttribute("data-testid", `${id}-row`);
  });
}

function tagSheet(dialog: Element, state: AgentSelectorState) {
  const sheet = dialog.firstElementChild;
  if (!sheet) return;
  const [header, content] = sheet.children;
  dialog.setAttribute("data-testid", "panel-overlay");
  sheet.setAttribute("data-testid", "panel-sheet");
  header?.setAttribute("data-testid", "panel-header");
  header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
  header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
  content?.setAttribute("data-testid", "panel-content");
  if (content) tagOptions(content, state, "button");
}

function StateFrame({ state, onActivate }: { state: AgentSelectorState; onActivate: (state: AgentSelectorState) => void }) {
  const [name, setName] = useState(state.agentName);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!state.open) return;
    const trigger = frame.current?.querySelector("button");
    trigger?.focus();
    trigger?.click();
  }, [state.open]);

  return (
    <div
      ref={frame}
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ width: state.width }}
      onPointerDownCapture={() => onActivate(state)}
      onClickCapture={() => onActivate(state)}
      onFocusCapture={() => onActivate(state)}
      onKeyDownCapture={() => onActivate(state)}
    >
      <DirectionProvider direction={state.direction}>
        <Tag id={state.id}>
          <AgentSelector
            agentName={name}
            directory={state.directory}
            filter={state.filter}
            dropdownPortalToBody={state.dropdownPortalToBody}
            onChange={setName}
          />
        </Tag>
      </DirectionProvider>
    </div>
  );
}

function seedFixture() {
  const config = useConfigStore.getState();
  useConfigStore.setState({
    activeDirectoryKey: activeDirectory,
    agents: standardAgents,
    agentsLoaded: true,
    directoryScoped: Object.fromEntries(agentSelectorStates.map((state) => [
      state.directory, { ...config, agents: state.agents, agentsLoaded: state.ready },
    ])),
    loadAgents: async () => true,
  });
  for (const state of agentSelectorStates) {
    if (state.unavailable) {
      setWorktreeBootstrapState(state.directory, { status: "failed", error: "Setup failed", updatedAt: 1 });
    }
  }
}

export function CommandsAgentSelectorFixture() {
  const [requested] = useState(() => {
    seedFixture();
    const value = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
    const state = agentSelectorStates.find(({ id }) => id !== defaultStateID && id === value);
    useUIStore.setState({ isMobile: state?.mobile === true });
    return state?.id;
  });
  const [mobile, setMobile] = useState(false);
  const active = useRef<AgentSelectorState | null>(null);
  useLayoutEffect(() => {
    if (agentSelectorStates.find(({ id }) => id === requested)?.localized) {
      void useI18nStore.getState().setLocale("ar");
    }
  }, [requested]);
  useLayoutEffect(() => {
    const tag = () => {
      const dialog = document.querySelector("#mobile-overlay-root [role=dialog]");
      if (dialog && active.current?.mobile) tagSheet(dialog, active.current);
      for (const menu of document.querySelectorAll('[data-slot="dropdown-menu-content"]')) {
        const trigger = [...document.querySelectorAll('button[aria-expanded="true"]')].find(
          (el) => menu.id && el.getAttribute("aria-controls") === menu.id,
        );
        const state = agentSelectorStates.find(({ id }) => id === trigger?.getAttribute("data-testid")) ?? active.current;
        if (state && !state.mobile) tagOptions(menu, state, '[role="menuitem"]');
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);

  return (
    <LogoProviders>
      <div style={{ width: 480, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {selectorFixtureStates(requested, mobile).map((state) => (
          <StateFrame key={state.id} state={state} onActivate={(next) => { active.current = next; }} />
        ))}
        {requested ? null : (
          <button
            type="button"
            data-testid={deviceSwitchID}
            className="h-8 typography-meta"
            onClick={() => {
              useUIStore.setState({ isMobile: !mobile });
              setMobile(!mobile);
            }}
          >
            {mobile ? "Desktop" : "Mobile"}
          </button>
        )}
      </div>
    </LogoProviders>
  );
}
