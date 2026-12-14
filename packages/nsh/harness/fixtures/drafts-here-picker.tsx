import { host, signal, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { showLocale, t } from "../../src/lib/i18n";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { DraftsHerePicker, MobileDraftsHerePicker } from "../../src/ui/drafts-here-picker";
import { draftPickerDirectory, draftPickerOpenId, pickerDrafts, pickerStates } from "../../src/ui/drafts-here-picker.states";
import { probe } from "../probe";

export function DraftsHerePickerFixture() {
  const states = pickerStates(String(host.params.state ?? ""));
  const [scope] = states;
  const now = Date.now();
  const drafts = signal(pickerDrafts(scope, now));
  const ready = signal(!scope.locale);
  if (scope.locale) void showLocale(scope.locale).then((loaded) => ready.set(loaded));
  const runtimeKey = scope.scope === "other-runtime" ? "inactive-fixture-runtime" : getRuntimeKey();
  useSessionUIStore.setState({
    currentSessionId: scope.scope === "session" ? "existing-session" : null,
    newSessionDraft: {
      ...useSessionUIStore.getState().newSessionDraft,
      open: scope.scope !== "closed",
      target: scope.scope === "chat" ? "chat" : "project",
      directoryOverride: `${draftPickerDirectory}/`,
      workDraftId: draftPickerOpenId,
    },
  });

  return (
    <View testID="fixture" class="w-full h-full items-start gap-3 bg-background px-4 pt-14 text-foreground antialiased">
      {ready() ? states.map((state) => {
        const open = signal(state.open === true);
        const Picker = state.mobile ? MobileDraftsHerePicker : DraftsHerePicker;
        return (
          <View
            testID={`${state.id}-frame`}
            class="min-h-7 flex-row items-center"
            style={{ width: state.width, direction: state.direction }}
          >
            <Picker
              testID={state.id}
              storedDrafts={{ runtimeKey, drafts: drafts() }}
              open={open()}
              onOpenChange={(next) => {
                if (open() === next) return;
                probe(`${state.id}:${next ? "open" : "close"}`)();
                open.set(next);
              }}
              draftLabel={(draft) => state.data.find((entry) => entry.id === draft.id)?.label ?? ""}
              draftTimeLabel={(updatedAt) => t("common.relative.minutesAgoCompact", {
                count: Math.floor((now - updatedAt) / 60_000),
              })}
              onOpenDraft={(draft) => {
                probe(`open:${draft.id}`)();
                useSessionUIStore.setState(({ newSessionDraft }) => ({
                  newSessionDraft: { ...newSessionDraft, workDraftId: draft.id, targetFolderId: draft.targetFolderId },
                }));
              }}
              onDiscardDraft={(draft) => {
                probe(`discard:${draft.id}`)();
                drafts.set(drafts().filter((entry) => entry.id !== draft.id));
              }}
            />
          </View>
        );
      }) : null}
    </View>
  );
}
