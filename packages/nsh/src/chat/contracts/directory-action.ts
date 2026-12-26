import { normalizeTerminalDirectory } from "@/lib/pathNormalization";
import { isActiveProjectActionTab, useTerminalStore } from "@/stores/useTerminalStore";
import { terminalRevision as revision } from "../../sources/native-signals";
import { select } from "../../state/bind";
import { effect } from "nsh";
import { Workspace } from "openchamber-native";
import { groupTerminalSessionsByDirectory, terminalSessionListSchema, terminalSessionsOn } from "@/lib/terminalSessionList";

export function followDirectoryActions() {
  effect(() => {
    if (!revision().revision) return;
    let current = true;
    const actionMutationRevisions = new Map(useTerminalStore.getState().actionMutationRevisions);
    void Workspace.terminalSessions().then((json) => {
      if (!current) return;
      const sessions = terminalSessionListSchema.parse(JSON.parse(json));
      const groups = groupTerminalSessionsByDirectory(terminalSessionsOn(sessions, ""));
      const store = useTerminalStore.getState();
      for (const directory of new Set([...store.sessions.keys(), ...groups.keys()])) {
        store.reconcileServerSessions(directory, groups.get(directory) ?? [], { startedActionMutationRevisions: actionMutationRevisions });
      }
    }).catch(() => undefined);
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
