import { computed, signal, Text, View, windowSize } from "nsh";

import { formatSessionCompactDateLabel } from "@/components/session/sidebar/utils";
import { useSessionDraftRow } from "@/components/session/sidebar/works/useSessionDraftRow";
import { normalizePath } from "@/lib/pathNormalization";
import { useSessionDraftsStore, type SessionDraft } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { getRuntimeKey } from "../state/runtime-switch";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { TooltipContent, TooltipView } from "./tooltip";

export type DraftsHerePickerProps = {
  storedDrafts?: { runtimeKey: string | null; drafts: readonly SessionDraft[] };
  draftLabel?: (draft: SessionDraft) => string;
  draftTimeLabel?: (updatedAt: number) => string;
  onOpenDraft?: (draft: SessionDraft) => void;
  onDiscardDraft?: (draft: SessionDraft) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
};

export type MobileDraftsHerePickerProps = Omit<DraftsHerePickerProps, "onDiscardDraft">;

const EMPTY: readonly SessionDraft[] = [];
const noop = (): void => undefined;

function useDraftsHere(props: MobileDraftsHerePickerProps) {
  const directory = select(useSessionUIStore, (state) =>
    !state.currentSessionId && state.newSessionDraft.open && state.newSessionDraft.target === "project"
      ? normalizePath(state.newSessionDraft.directoryOverride)
      : null,
  );
  const openDraftId = select(useSessionUIStore, (state) => state.newSessionDraft.workDraftId);
  const liveRuntimeKey = select(useSessionDraftsStore, (state) => state.runtimeKey);
  const liveDrafts = select(useSessionDraftsStore, (state) => state.drafts);
  return computed(() => {
    const path = directory();
    const stored = props.storedDrafts ?? { runtimeKey: liveRuntimeKey(), drafts: liveDrafts() };
    if (!path || !stored || stored.runtimeKey !== getRuntimeKey()) return EMPTY;
    return stored.drafts
      .filter((draft) => draft.id !== openDraftId() && normalizePath(draft.directory) === path)
      .sort((left, right) => right.updatedAt - left.updatedAt);
  });
}

function usePicker(props: MobileDraftsHerePickerProps) {
  const drafts = useDraftsHere(props);
  return {
    drafts,
    visible: computed(() => drafts().length > 0),
    countLabel: () => t(
      drafts().length === 1 ? "chat.draftTarget.drafts.triggerSingle" : "chat.draftTarget.drafts.triggerPlural",
      { count: drafts().length },
    ),
  };
}

function usePopup(props: MobileDraftsHerePickerProps) {
  const localOpen = signal(false);
  return {
    open: () => props.open ?? localOpen(),
    setOpen(open: boolean) {
      if (props.open === undefined) localOpen.set(open);
      props.onOpenChange?.(open);
    },
  };
}

function heading() {
  return t("chat.draftTarget.drafts.heading");
}

function rowID(testID: string | undefined, id: string) {
  return testID && `${testID}-row-${id}`;
}

function useLiveRow(props: MobileDraftsHerePickerProps, draft: () => SessionDraft, onNavigate: () => void) {
  return props.onOpenDraft ? null : useHook(() => useSessionDraftRow(draft(), onNavigate));
}

function timeFor(props: MobileDraftsHerePickerProps, draft: SessionDraft) {
  return (props.draftTimeLabel ?? formatSessionCompactDateLabel)(draft.updatedAt);
}

function labelFor(props: MobileDraftsHerePickerProps, draft: SessionDraft, liveLabel?: string) {
  const count = draft.attachments.length;
  return props.draftLabel?.(draft) || liveLabel || t(
    count === 1 ? "sessions.sidebar.draft.attachmentsSingle" : "sessions.sidebar.draft.attachmentsPlural",
    { count },
  );
}

function DraftMenuItem(props: { picker: DraftsHerePickerProps; draft: SessionDraft }) {
  const hovered = signal(false);
  const focused = signal(false);
  const highlighted = () => hovered() || focused();
  const row = useLiveRow(props.picker, () => props.draft, noop);
  const label = () => labelFor(props.picker, props.draft, row?.().label);
  const time = () => timeFor(props.picker, props.draft);
  const id = () => rowID(props.picker.testID, props.draft.id);
  return (
    <View
      class="relative"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
    >
      <DropdownMenuItem
        testID={id()}
        accessibilityLabel={highlighted() || !time() ? label() : `${label()} ${time()}`}
        onSelect={() => (row ? row().open() : props.picker.onOpenDraft?.(props.draft))}
      >
        <Text class="min-w-0 flex-1 truncate text-start italic">{label()}</Text>
        <View class="min-w-4 shrink-0 items-end">
          <Text
            class={`shrink-0 text-[12px] leading-[17px] text-muted-foreground ${highlighted() ? "opacity-0" : ""}`}
            accessibilityElementsHidden={highlighted()}
          >
            {time()}
          </Text>
        </View>
      </DropdownMenuItem>
      {highlighted() ? (
        <View
          testID={id() && `${id()}-discard`}
          role="button"
          accessibilityLabel={t("sessions.sidebar.draft.discard")}
          class="absolute end-2 top-1/2 -mt-2 size-4 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
          onPress={() => (row ? row().discard() : props.picker.onDiscardDraft?.(props.draft))}
        >
          <Icon name="close" class="size-3" />
        </View>
      ) : null}
    </View>
  );
}

function DraftsMenu(props: {
  picker: DraftsHerePickerProps;
  drafts: readonly SessionDraft[];
  countLabel: string;
}) {
  const popup = usePopup(props.picker);
  const id = () => props.picker.testID;
  return (
    <View class="ms-auto shrink-0">
      <DropdownMenu
        open={popup.open()}
        onOpenChange={popup.setOpen}
        align="end"
        contentClass={`max-h-80 w-[${Math.min(320, Math.max(0, windowSize().width - 32))}px]`}
        trigger={
          <TooltipView
            testID={id()}
            role="button"
            accessibilityLabel={props.countLabel}
            class="h-7 w-fit shrink-0 flex-row items-center justify-center gap-1 rounded-[7px] px-1.5 font-medium text-foreground focus-visible:bg-interactive-hover"
            tooltip={
              <TooltipContent testID={id() && `${id()}-tooltip`} side="top" sideOffset={8} disabled={popup.open()}>
                <Text>{heading()}</Text>
              </TooltipContent>
            }
          >
            <Icon name="edit" class="size-3.5 shrink-0 text-muted-foreground" />
            <Text class="whitespace-nowrap text-[13.5px] leading-[20px]">{props.countLabel}</Text>
            <Icon name="arrow-down-s" class="size-4 shrink-0 opacity-50" />
          </TooltipView>
        }
      >
        <DropdownMenuLabel testID={id() && `${id()}-heading`} label={heading()} />
        <Each of={props.drafts} key={(draft) => draft.id}>
          {(draft) => <DraftMenuItem picker={props.picker} draft={draft()} />}
        </Each>
      </DropdownMenu>
    </View>
  );
}

export function DraftsHerePicker(props: DraftsHerePickerProps) {
  const picker = usePicker(props);
  return () => picker.visible() ? (
    <DraftsMenu picker={props} drafts={picker.drafts()} countLabel={picker.countLabel()} />
  ) : null;
}

function DraftSheetRow(props: { picker: MobileDraftsHerePickerProps; draft: SessionDraft; onClose: () => void }) {
  const row = useLiveRow(props.picker, () => props.draft, props.onClose);
  return (
    <MobileSheetRow
      testID={rowID(props.picker.testID, props.draft.id)}
      label={<Text class="font-normal italic">{labelFor(props.picker, props.draft, row?.().label)}</Text>}
      labelDirection="auto"
      meta={timeFor(props.picker, props.draft)}
      onPress={() => {
        if (row) {
          row().open();
          return;
        }
        props.onClose();
        props.picker.onOpenDraft?.(props.draft);
      }}
    />
  );
}

export function MobileDraftsHerePicker(props: MobileDraftsHerePickerProps) {
  const picker = usePicker(props);
  const popup = usePopup(props);
  const close = () => popup.setOpen(false);
  return () => picker.visible() ? (
    <>
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={picker.countLabel()}
        class="ms-auto h-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row cursor-pointer items-center gap-1 rounded-lg px-1.5 text-[12px] leading-[17px] font-medium text-foreground/80 hover:bg-interactive-hover focus-visible:bg-interactive-hover"
        onPress={() => popup.setOpen(true)}
      >
        <Icon name="edit" class="size-3.5 shrink-0 text-muted-foreground" />
        <Icon name="arrow-down-s" class="size-3.5 shrink-0 text-muted-foreground" />
      </View>
      <MobileOverlayPanel
        open={popup.open()}
        title={heading()}
        onClose={close}
        closeLabel={t("dialog.common.actions.close")}
      >
        <Each of={picker.drafts()} key={(draft) => draft.id}>
          {(draft) => <DraftSheetRow picker={props} draft={draft()} onClose={close} />}
        </Each>
      </MobileOverlayPanel>
    </>
  ) : null;
}
