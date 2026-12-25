import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { SessionTreeItem } from "../../src/ui/session-tree-item";
import { parent, single } from "../../src/ui/session-tree-item.states";

bridgeI18n();
mount(() => {
  const shown = signal<"parent" | "single" | "none">("parent");
  const removed = signal<string[]>([]);
  const settled = signal(false);
  const loads: (() => void)[] = [];
  const answers: Promise<string[]>[] = [];
  const node = () => (shown() === "single" ? single : parent);
  const finish = () => {
    for (const load of loads.splice(0)) load();
    void Promise.all(answers).then(() => settled.set(true));
  };
  return (
    <View class="h-[600px] w-[400px] flex-col bg-background">
      <Button testID="ask" label="Ask" onPress={() => useUIStore.getState().setShowDeletionDialog(true)} />
      <Button testID="silent" label="Silent" onPress={() => useUIStore.getState().setShowDeletionDialog(false)} />
      <Button testID="unmount" label="Unmount" onPress={() => shown.set("none")} />
      <Button testID="reuse" label="Reuse" onPress={() => shown.set("single")} />
      <Button testID="server" label="Server" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "http://other.test" })} />
      <Button testID="finish" label="Finish" onPress={finish} />
      <Text>{() => `removed:${removed().join(",")}`}</Text>
      <Text>{() => (settled() ? "settled" : "loading")}</Text>
      {shown() !== "none" ? (
        <SessionTreeItem
          testID="row" rowKey="row" node={node()} projectId="p1" pinnedSessionIds={new Set()} expandedParents={new Set()} alwaysShowActions
          allowReselect={false} toggleParent={() => undefined} renderChildren={false}
          editingId={null} editingRowKey={null} setEditingId={() => undefined} setEditingRowKey={() => undefined}
          editTitle="" setEditTitle={() => undefined} openSidebarMenuKey={null} setOpenSidebarMenuKey={() => undefined}
          startFolderRename={() => undefined}
          resolveDescendantIds={(asked) => {
            const answer = new Promise<string[]>((resolve) => { loads.push(() => resolve(asked.children.map((item) => item.session.id))); });
            answers.push(answer);
            return answer;
          }}
          onRemoveSession={(removal) => { removed.update((ids) => [...ids, [removal.session.id, ...removal.descendantIds].join("+")]); }}
        />
      ) : null}
    </View>
  );
});
