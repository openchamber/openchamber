import { View } from "nsh";

import type { TurnChangedFile } from "@/components/chat/lib/turns/types";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../state/bind";
import { TurnChangedFilePills } from "../ui/turn-changed-file-pills";

export function FooterChangedFiles(props: {
  files: () => TurnChangedFile[] | undefined;
  directory?: () => string;
  turn?: () => { sessionId: string | null; turnId?: string };
}) {
  const show = select(useUIStore, (state) => state.showTurnChangedFiles);
  const open = ({ file }: { file: string }) => {
    const directory = props.directory?.();
    const turn = props.turn?.();
    if (!directory || !turn) return;
    const ui = useUIStore.getState();
    ui.setPendingTurnDiffFile({ file, ...turn, panelSessionId: useSessionUIStore.getState().currentSessionId });
    if (ui.isMobile) ui.navigateToDiff(file, false, "turn");
    else ui.openContextDiff(directory, file, false, "turn");
  };
  return (
    <If when={show() && props.files()?.length}>
      <View class="min-w-0 flex-row flex-wrap items-center gap-1.5">
        <TurnChangedFilePills files={props.files()} turnId={props.turn?.().turnId} isLatestTurn={props.turn?.().turnId === undefined} onOpenTurnDiff={open} />
      </View>
    </If>
  );
}
