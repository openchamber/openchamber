import { createContext, memo, useContext, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { SessionAiRenameMenuItem } from "@/components/session/SessionAiRenameMenuItem";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { opencodeClient, type MessagePage } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSmallModelStore } from "@/stores/useSmallModelStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { cancelSessionTitleGeneration, runSessionTitleGeneration } from "@/sync/session-title-generation";
import { SyncRuntimeContext, type SyncRuntime } from "@/sync/sync-runtime-context";
import { createWebAPIs } from "../../../../web/src/api/index";
import { sessionAiRenameFixture as fixture, sessionAiRenameMenuItemStates as states } from "../../../src/ui/session-ai-rename-menu-item.states";
import type { SessionAiRenameMenuItemState } from "../../../src/ui/session-ai-rename-menu-item.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const zeroTokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const never = () => new Promise<never>(() => {});
const Row = createContext<{ id: string; attempted: Set<string> } | null>(null);

function Item(props: React.ComponentProps<typeof DropdownMenuItem>) {
  const row = useContext(Row);
  return <DropdownMenuItem
    {...props}
    data-testid={row?.id}
    onClick={(event) => {
      if (!props.disabled && row) row.attempted.add(row.id);
      props.onClick?.(event);
    }}
  />;
}

function completedTurn(sessionID: string): MessagePage {
  return {
    cursor: {},
    items: [
      {
        info: { id: "question", sessionID, role: "user", time: { created: 1 } },
        parts: [{ id: "question-text", sessionID, messageID: "question", type: "text", text: "Review the sidebar" }],
      },
      {
        info: {
          id: "answer", sessionID, role: "assistant", providerID: "provider", modelID: "model",
          agent: "build", time: { created: 2, completed: 3 }, finish: "stop", cost: 0, tokens: zeroTokens,
        },
        parts: [{ id: "answer-text", sessionID, messageID: "answer", type: "text", text: "Review complete" }],
      },
    ],
  };
}

function setup(attempted: Set<string>) {
  const i18n = useI18nStore.getState();
  const smallModel = useSmallModelStore.getState();
  const getSession = opencodeClient.getSession;
  const runtimeKey = getRuntimeKey();
  const childStores = new ChildStoreManager();
  const messageLoader = new SessionMessageLoader(childStores, {
    runtimeKey,
    sdk: {
      getSessionMessages: async (id) => id.endsWith("-empty") ? { items: [], cursor: {} } : completedTurn(id),
    },
  });
  const runtime: SyncRuntime = {
    childStores,
    messageLoader,
    runtimeKey,
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => "/fixture", subscribe: () => () => {} },
  };
  useI18nStore.setState({ locale: fixture.locale, dictionary: dict });
  useSmallModelStore.setState({
    ensureFresh: async () => {},
    byKey: { [`${runtimeKey}::/fixture/no-small-model`]: { availability: "unavailable", fetchedAt: Date.now() } },
  });
  opencodeClient.getSession = async (id, directory) => {
    if (id.endsWith("-error") || !directory) throw new Error("History unavailable");
    if (id.endsWith("-checking") || attempted.delete(id)) return never();
    return {
      id, directory, projectID: "fixture", title: "Sidebar", cost: 0, tokens: zeroTokens,
      time: { created: 1, updated: 2 },
    };
  };
  const pending = states.find((state) => state.pending);
  if (pending?.directory) {
    void runSessionTitleGeneration(
      { runtimeKey, directory: pending.directory, sessionID: pending.id },
      (signal) => new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true })),
    );
  }
  return {
    runtime,
    restore: () => {
      if (pending) cancelSessionTitleGeneration(pending.id, runtimeKey);
      messageLoader.dispose();
      childStores.disposeAll();
      opencodeClient.getSession = getSession;
      useI18nStore.setState(i18n);
      useSmallModelStore.setState(smallModel);
    },
  };
}

const UnsupportedRow = memo(function UnsupportedRow({ state }: { state: SessionAiRenameMenuItemState }) {
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      const previous = getRegisteredRuntimeAPIs();
      const apis = previous ?? createWebAPIs();
      registerRuntimeAPIs({ ...apis, runtime: { platform: "vscode", label: "vscode", isDesktop: false, isVSCode: true } });
      try {
        flushSync(() => setMounted(true));
      } finally {
        registerRuntimeAPIs(previous);
      }
    });
    return () => { current = false; };
  }, []);
  return mounted ? <RenameRow state={state} open /> : null;
});

function RenameRow({ state, open }: { state: SessionAiRenameMenuItemState; open: boolean }) {
  return <SessionAiRenameMenuItem sessionID={state.id} directory={state.directory} open={open} Item={Item} />;
}

function tagHintTriggers(root: HTMLElement) {
  for (const state of states) {
    root.querySelector(`[data-testid="${state.id}-frame"] [data-slot="tooltip-trigger"]`)
      ?.setAttribute("data-testid", `${state.id}-hint-trigger`);
  }
}

function Menu({ attempted }: { attempted: Set<string> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  return <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="sm" data-testid={fixture.trigger}>{t(fixture.triggerLabel)}</Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side="bottom">
      {states.map((state) => (
        <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
          <Row.Provider value={{ id: state.id, attempted }}>
            {state.name === "unsupported" ? <UnsupportedRow state={state} /> : <RenameRow state={state} open={open} />}
          </Row.Provider>
        </div>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function SessionAiRenameMenuItemFixture() {
  const [attempted] = useState(() => new Set<string>());
  const [runtime, setRuntime] = useState<SyncRuntime | null>(null);
  useLayoutEffect(() => {
    const fixtureRuntime = setup(attempted);
    setRuntime(fixtureRuntime.runtime);
    return fixtureRuntime.restore;
  }, [attempted]);
  return (
    <div style={{ width: 720, height: 528, padding: 16 }}>
      <PortalsInFixture />
      <Tagger apply={tagHintTriggers} />
      {runtime ? <I18nProvider><SyncRuntimeContext.Provider value={runtime}>
        <Menu attempted={attempted} />
      </SyncRuntimeContext.Provider></I18nProvider> : null}
    </div>
  );
}
