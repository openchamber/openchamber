import { useEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { StatusRowContainer } from "@/components/chat/StatusRowContainer";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getEffectiveShortcutCombo, ShortcutDispatcher, shortcutRegistry } from "@/lib/shortcuts";
import { useConfigStore } from "@/stores/useConfigStore";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  statusRowContainerConfig, statusRowContainerLocale, statusRowContainerStates,
} from "../../../src/ui/status-row-container.states";
import { Tagger } from "./tag";

const directory = "/status-row-container-fixture";
const runtimeKey = "reference:status-row-container";
const backgroundID = "status-row-container-background";

function seed() {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  const store = childStores.ensureChild(directory, { bootstrap: false });
  for (const { id, source, props } of statusRowContainerStates) {
    const info = props.working?.retryInfo;
    const messageID = `${id}-assistant`;
    const part = { id: `${id}-part`, sessionID: id, messageID };
    store.setState((state) => ({
      session_status: {
        ...state.session_status,
        [id]: source === "idle" ? { type: "idle" }
          : source === "retry" ? { type: "retry", attempt: info?.attempt ?? 1, next: info?.next ?? 0, message: "Rate limited" }
          : { type: "busy" },
      },
      message: props.activeModel ? {
        ...state.message,
        [id]: [{
          id: messageID, sessionID: id, role: "assistant", time: { created: 1 }, agent: "build",
          providerID: props.activeModel.providerId, modelID: props.activeModel.modelId,
        }],
      } : state.message,
      part: source === "shell" ? {
        ...state.part,
        [messageID]: [{ ...part, type: "tool", callID: `${id}-call`, tool: "shell", state: { status: "running", input: {}, time: { start: 1 } } }],
      } : source === "text" ? {
        ...state.part,
        [messageID]: [{ ...part, type: "text", text: "In progress" }],
      } : state.part,
      permission: source === "permission" ? {
        ...state.permission,
        [id]: [{ id: `${id}-request`, sessionID: id, action: "shell", resources: [], metadata: {} }],
      } : state.permission,
    }));
  }
  const finish = (id: string) => {
    store.setState((state) => ({ session_status: { ...state.session_status, [id]: { type: "idle" } } }));
  };
  return { finish, sync: {
    childStores,
    runtimeKey,
    directory,
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => directory, subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  } };
}

function tagRows(root: HTMLElement) {
  for (const { id } of statusRowContainerStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.firstElementChild?.setAttribute("data-testid", id);
  }
  root.querySelector(`[data-testid="${backgroundID}-frame"] [data-slot="tooltip-trigger"]`)
    ?.setAttribute("data-testid", `${backgroundID}-background`);
}

function Rows() {
  return (
    <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tagRows} />
      {statusRowContainerStates.map(({ id, width, direction }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <ChatColumnSessionContext.Provider value={{ sessionId: id, directory }}>
            <StatusRowContainer />
          </ChatColumnSessionContext.Provider>
        </div>
      ))}
    </div>
  );
}

export function StatusRowContainerFixture() {
  const [{ finish, sync }] = useState(seed);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { providers, currentAgentName } = useConfigStore.getState();
    const { loadMcpConfigs } = useMcpConfigStore.getState();
    const { sessionAbortFlags } = useSessionUIStore.getState();
    const originalBackground = opencodeClient.backgroundSessionWork;

    useConfigStore.setState(statusRowContainerConfig);
    useMcpConfigStore.setState({ loadMcpConfigs: async () => true });
    const flags = new Map(sessionAbortFlags);
    flags.set("status-row-container-aborted", { acknowledged: false, timestamp: 1 });
    useSessionUIStore.setState({ sessionAbortFlags: flags });
    opencodeClient.backgroundSessionWork = async (id, location) => {
      if (id !== backgroundID || location !== directory) throw new Error("Unexpected background work target");
      finish(id);
    };

    const dispatcher = new ShortcutDispatcher({ registry: shortcutRegistry, getBinding: (id) => getEffectiveShortcutCombo(id) });
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && dispatcher.dispatch(event)) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);

    const portals = new MutationObserver(() => {
      const root = document.getElementById("fixture");
      if (!root) return;
      const trigger = root.querySelector(`[data-testid="${backgroundID}-background"]`);
      const tooltip = document.getElementById(trigger?.getAttribute("aria-describedby") ?? "");
      tooltip?.setAttribute("data-testid", `${backgroundID}-background-tooltip`);
    });
    portals.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-describedby"] });

    let mounted = true;
    void useI18nStore.getState().setLocale(statusRowContainerLocale).then((loaded) => {
      if (mounted) setReady(loaded);
    });
    return () => {
      mounted = false;
      portals.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      opencodeClient.backgroundSessionWork = originalBackground;
      useConfigStore.setState({ providers, currentAgentName });
      useMcpConfigStore.setState({ loadMcpConfigs });
      useSessionUIStore.setState({ sessionAbortFlags });
      sync.messageLoader.dispose();
      sync.childStores.disposeAll();
    };
  }, [finish, sync]);

  return ready && (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <Rows />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
