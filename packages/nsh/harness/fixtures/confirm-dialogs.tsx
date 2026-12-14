import { host, platform, signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { BulkSessionDeleteConfirmDialog, FolderDeleteConfirmDialog, SessionDeleteConfirmDialog } from "../../src/ui/confirm-dialogs";
import { confirmDialogsOpenerKey, confirmDialogsStates } from "../../src/ui/confirm-dialogs.states";
import type { ConfirmDialogsState } from "../../src/ui/confirm-dialogs.states";
import { FOCUS_FILL } from "../../src/ui/focus";
import { probe } from "../probe";

function ConfirmDialogsFrame({ state }: { state: ConfirmDialogsState }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.locale) void showLocale(state.locale);
  const open = signal(state.initiallyOpen !== false);
  const showDeletionDialog = signal(state.showDeletionDialog !== false);
  const openDialog = probe(`${state.id}:open`);
  const confirm = probe(`${state.id}:confirm`);
  const setValue = (next: ConfirmDialogsState["request"] | null) => {
    probe(`${state.id}:value:${next === null ? "null" : "request"}`)();
    open.set(next !== null);
  };
  const setShowDeletionDialog = (next: boolean) => {
    probe(`${state.id}:preference:${next}`)();
    showDeletionDialog.set(next);
  };
  const onConfirm = () => {
    confirm();
    if (!state.keepOpenOnConfirm) open.set(false);
  };
  const dialog = () => {
    switch (state.kind) {
      case "session":
        return <SessionDeleteConfirmDialog testID={state.id} bottomSheet={state.bottomSheet}
          value={open() ? state.request : null} setValue={setValue}
          showDeletionDialog={showDeletionDialog()} setShowDeletionDialog={setShowDeletionDialog} onConfirm={onConfirm} />;
      case "bulk":
        return <BulkSessionDeleteConfirmDialog testID={state.id}
          value={open() ? state.request : null} setValue={setValue}
          showDeletionDialog={showDeletionDialog()} setShowDeletionDialog={setShowDeletionDialog} onConfirm={onConfirm} />;
      case "folder":
        return <FolderDeleteConfirmDialog testID={state.id}
          value={open() ? state.request : null} setValue={setValue} onConfirm={onConfirm} />;
    }
  };
  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground" style={{ direction: state.direction ?? "ltr" }}>
      {!state.locale || locale() === state.locale ? (
        <>
          <View class="p-4 items-start" accessibilityElementsHidden={open()}>
            <View
              testID={`${state.id}-open`}
              class={`flex-row items-center h-8 rounded-[7px] border border-border px-3 text-[13.5px] leading-[20px] ${FOCUS_FILL}`}
              role="button"
              accessibilityLabel={t(confirmDialogsOpenerKey)}
              onPress={() => { openDialog(); open.set(true); }}
            >
              <Text>{t(confirmDialogsOpenerKey)}</Text>
            </View>
          </View>
          {dialog()}
        </>
      ) : null}
    </View>
  );
}

export const confirmDialogsFixtures = confirmDialogsStates.map((state) => [
  state.id,
  () => <ConfirmDialogsFrame state={state} />,
] as const);
