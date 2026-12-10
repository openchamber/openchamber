import { normalizeTerminalDirectory } from "@/lib/pathNormalization";
import { isActiveProjectActionTab, useTerminalStore } from "@/stores/useTerminalStore";
import { select } from "../../state/bind";
import { effect } from "nsh";
import { Workspace } from "openchamber-native";
import { parseTerminalSessionList } from "@/lib/terminalSessionList";
import { groupTerminalSessionsByDirectory } from "@/lib/projectActionTerminal";

const revision = await Workspace.terminalRevision();

export function followDirectoryActions() {
  effect(() => {
    if (!revision().revision) return;
    let current = true;
    const actionMutationRevisions = new Map(useTerminalStore.getState().actionMutationRevisions);
    void Workspace.terminalSessions().then((json) => {
      if (!current) return;
      const groups = groupTerminalSessionsByDirectory(parseTerminalSessionList(JSON.parse(json), ""));
      const store = useTerminalStore.getState();
      for (const directory of new Set([...store.sessions.keys(), ...groups.keys()])) {
        store.reconcileServerSessions(directory, groups.get(directory) ?? [], { startedActionMutationRevisions: actionMutationRevisions });
      }
    }).catch(() => { /* Keep the last successful snapshot until the next invalidation. */ });
    return () => { current = false; };
  });
}

export function directoryAction(directory: string) {
  const key = normalizeTerminalDirectory(directory);
  return {
    directory: key,
    active: select(useTerminalStore, (store) => store.sessions.get(key)?.tabs.some(isActiveProjectActionTab) ?? false),
  };
}
