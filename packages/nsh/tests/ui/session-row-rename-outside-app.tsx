import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { SessionRowRename } from "../../src/ui/session-row-rename";

function SessionRowRenameOutsideApp() {
  const draft = signal("Old title");
  const calls = signal("");
  const open = signal(true);
  const end = (call: string) => {
    calls.update((all) => `${all}${call};`);
    open.set(false);
  };
  return (
    <View class="p-4" style={{ width: 360 }}>
      {() => open() ? (
        <SessionRowRename testID="row" sessionRowKey="row" depth={0} isTwoLineRow={false} isOneLineTimelineRow={false} isActive={false}
          repeat={false} timelineProject={null} tooltipProjectLabel={null} tooltipBranchLabel={null} branchPlace={null} machineName={null}
          primaryRef={null} moreRefCount={0} goal={null} draft={draft()} setDraft={draft.set}
          onSave={(title) => end(`save:${title ?? ""}`)} onCancel={() => end("cancel")} />
      ) : null}
      <View testID="outside" onPress={() => undefined} class="h-10 w-full"><Text>{`calls ${calls()}`}</Text></View>
    </View>
  );
}

mount(SessionRowRenameOutsideApp);
