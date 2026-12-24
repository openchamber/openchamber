import { useLayoutEffect, useState } from "react";

import { PermissionActions, PermissionCard } from "@/components/chat/PermissionCard";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/bindings";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { permissionCardStatesOf, SHORTCUT_OVERRIDES } from "../../../src/ui/permission-card.states";
import type { PermissionCardFixtureKind, PermissionCardState } from "../../../src/ui/permission-card.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const UNASSIGNED = {
  permission_allow_once: UNASSIGNED_SHORTCUT,
  permission_allow_always: UNASSIGNED_SHORTCUT,
  permission_deny: UNASSIGNED_SHORTCUT,
};

const seed = (kind: PermissionCardFixtureKind) => {
  useUIStore.setState({ shortcutOverrides: kind === "shortcuts" ? { ...SHORTCUT_OVERRIDES } : UNASSIGNED });
  useConnectionRecoveryStore.setState({ actionsUnavailable: kind === "offline" });
  useDirectoryStore.setState({ homeDirectory: "" });
};

const tagActions = (root: Element, id: string, variant: "inline" | "dock") => {
  root.setAttribute("data-testid", id);
  const isNote = (button: Element) => button.querySelector("svg") !== null && button.textContent === "";
  const all = [...root.querySelectorAll("button")];
  all.find(isNote)?.setAttribute("data-testid", `${id}-add-note`);
  const buttons = all.filter((button) => !isNote(button));
  const names = variant === "dock"
    ? ["deny", ...(buttons.length === 3 ? ["always"] : []), "once"]
    : ["once", ...(buttons.length === 3 ? ["always"] : []), "deny"];
  buttons.forEach((button, index) => {
    button.setAttribute("data-testid", `${id}-${names[index]}`);
    button.querySelector("kbd")?.setAttribute("data-testid", `${id}-${names[index]}-shortcut`);
  });
  root.querySelector(":scope > span.typography-meta")?.setAttribute("data-testid", `${id}-offline`);
  if (variant === "inline") root.querySelector(":scope > div:has(> .animate-spin)")?.setAttribute("data-testid", `${id}-responding`);
};

const tag = (states: readonly PermissionCardState[]) => (fixture: HTMLElement) => {
  for (const state of states) {
    const frame = fixture.querySelector(`[data-testid="${state.id}-frame"]`);
    const root = frame?.firstElementChild;
    if (!root) continue;
    if (state.kind === "actions") {
      tagActions(root, state.id, state.variant);
      continue;
    }
    root.setAttribute("data-testid", state.id);
    const card = root.querySelector(".chat-column > div");
    const [header, ...rest] = [...(card?.children ?? [])];
    header?.setAttribute("data-testid", `${state.id}-header`);
    header?.querySelector("span.typography-meta")?.setAttribute("data-testid", `${state.id}-title`);
    header?.querySelector("span[dir='auto']")?.setAttribute("data-testid", `${state.id}-tool`);
    const actions = rest[rest.length - 1];
    if (actions) tagActions(actions, `${state.id}-actions`, "inline");
    const body = rest.find((element) => element.classList.contains("px-2") && element.classList.contains("py-2"));
    body?.setAttribute("data-testid", `${state.id}-content-body`);
    rest.find((element) => element.classList.contains("border-b"))?.setAttribute("data-testid", `${state.id}-content-held`);
    body?.querySelector(":scope > div.mb-2 > div.font-medium")?.setAttribute("data-testid", `${state.id}-content-summary`);
    body?.querySelectorAll(":scope > div.mb-2 li").forEach((item, index) => item.setAttribute("data-testid", `${state.id}-content-target-${index}`));
    body?.querySelector(":scope > div[dir='auto'].whitespace-pre-wrap")?.setAttribute("data-testid", `${state.id}-content-message`);
    body?.querySelector("details")?.setAttribute("data-testid", `${state.id}-content-details`);
    body?.querySelector("details > summary")?.setAttribute("data-testid", `${state.id}-content-details-toggle`);
  }
};

function StateView({ state }: { state: PermissionCardState }) {
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      {state.kind === "card" ? (
        <PermissionCard permission={state.permission} />
      ) : (
        <PermissionActions permission={state.permission} variant={state.variant} isResponding={state.isResponding} onRespond={() => {}} />
      )}
    </div>
  );
}

function Fixture({ kind }: { kind: PermissionCardFixtureKind }) {
  useState(() => seed(kind));
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:permission-card";
    const directory = "";
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  const states = permissionCardStatesOf[kind];
  return (
    <LogoProviders>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <ChatColumnSessionContext.Provider value={{ sessionId: "session-1", directory: null }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {states.map((state) => <StateView key={state.id} state={state} />)}
            </div>
            <Tagger apply={tag(states)} />
          </ChatColumnSessionContext.Provider>
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </LogoProviders>
  );
}

export const PermissionCardFixture = () => <Fixture kind="default" />;
export const PermissionCardOfflineFixture = () => <Fixture kind="offline" />;
export const PermissionCardShortcutsFixture = () => <Fixture kind="shortcuts" />;
