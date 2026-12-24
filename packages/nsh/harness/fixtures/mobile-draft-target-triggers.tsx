import { host, platform, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileDraftTargetTriggers } from "../../src/ui/mobile-draft-target-triggers";
import { mobileDraftTargetCases, mobileDraftTargetTriggersStates } from "../../src/ui/mobile-draft-target-triggers.states";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { probe } from "../probe";

const setLead = (lead: boolean) => useSessionUIStore.setState(({ newSessionDraft }) => ({ newSessionDraft: { ...newSessionDraft, lead } }));

export function MobileDraftTargetTriggersFixture() {
  const selected = mobileDraftTargetTriggersStates.find(({ id }) => id === host.params.case);
  useSessionUIStore.setState((state) => ({
    currentSessionId: null,
    newSessionDraft: {
      ...state.newSessionDraft,
      open: true,
      target: "project",
      directoryOverride: selected?.props.selectedDirectory ?? null,
      workDraftId: undefined,
      lead: selected?.lead ?? false,
    },
  }));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileDraftTargetCases(selected?.id).map(({ id, width, direction, props, space, folderName, drafts }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MobileDraftTargetTriggers
            {...props}
            testID={id}
            selectedIsSpace={space}
            onOpenPicker={(picker) => probe(`${id}:${picker}`)()}
            folderTarget={{ open: true, folderName }}
            draftKind={{
              setDraftLead: (next: boolean) => {
                setLead(next);
                probe(`${id}-lead:${next}`)();
              },
            }}
            draftsHere={{
              storedDrafts: drafts ? { runtimeKey: getRuntimeKey(), drafts } : undefined,
              draftLabel: (draft) => draft.text,
              onOpenDraft: (draft) => probe(`${id}-draft:${draft.id}`)(),
            }}
          />
        </View>
      ))}
    </View>
  );
}
