import { cleanup, host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { FileTreeMoveDialog } from "../../src/ui/file-tree-move-dialog";
import { fileTreeMoveDialogState, fileTreeMoveDialogStates } from "../../src/ui/file-tree-move-dialog.states";
import { probe } from "../probe";

function FileTreeMoveDialogFixture() {
  const state = fileTreeMoveDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const pendingMove = signal(state.props.pendingMove);
  const cancel = probe(`${state.id}:cancel`);
  const confirm = probe(`${state.id}:confirm`);
  const save = useUIStore.getState().setConfirmFileTreeMove;
  useUIStore.setState({
    confirmFileTreeMove: state.confirmFileTreeMove,
    setConfirmFileTreeMove: (value) => {
      probe(`${state.id}:preference:${value}`)();
      save(value);
    },
  });
  cleanup(() => useUIStore.setState({ setConfirmFileTreeMove: save }));
  if (locale() !== state.locale) void showLocale(state.locale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="w-full h-full bg-background text-foreground" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} class="w-full h-full" />
      {locale() === state.locale ? (
        <FileTreeMoveDialog
          root={state.props.root}
          pendingMove={pendingMove()}
          testID={state.id}
          onCancel={() => { cancel(); pendingMove.set(null); }}
          onConfirm={() => { confirm(); pendingMove.set(null); }}
        />
      ) : null}
    </View>
  );
}

export const fileTreeMoveDialogFixtures = fileTreeMoveDialogStates.map(({ id }) => [id, FileTreeMoveDialogFixture] as const);
