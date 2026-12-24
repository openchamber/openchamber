import { Image, Text, View } from "nsh";
import type { Session } from "@/lib/opencode/model";

import { direction, t } from "../lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";

export type DeleteSessionConfirmState = {
  session: Session;
  descendantIds: string[];
  archivedBucket: boolean;
} | null;

export type BulkDeleteSessionsConfirmState = {
  sessionIds: string[];
  sessionCount: number;
  archivedBucket: boolean;
} | null;

export type DeleteFolderConfirmState = {
  scopeKey: string;
  folderId: string;
  folderName: string;
  subFolderCount: number;
  sessionCount: number;
} | null;

type DialogOptions<Value> = {
  value: Value;
  setValue: (next: Value) => void;
  testID?: string;
  bottomSheet?: boolean;
};

type ConfirmationPreference = {
  showDeletionDialog: boolean;
  setShowDeletionDialog: (next: boolean) => void;
};

export type SessionDeleteConfirmDialogProps = DialogOptions<DeleteSessionConfirmState> & ConfirmationPreference & {
  onConfirm: () => Promise<void> | void;
};

export type BulkSessionDeleteConfirmDialogProps = DialogOptions<BulkDeleteSessionsConfirmState> & ConfirmationPreference & {
  onConfirm: () => Promise<void> | void;
};

export type FolderDeleteConfirmDialogProps = DialogOptions<DeleteFolderConfirmState> & {
  onConfirm: () => void;
};

const BUTTON = `flex-row items-center justify-center h-8 rounded-[7px] px-3 text-[13.5px] leading-[20px] ${FOCUS_FILL}`;

function ConfirmationDialog(props: {
  open: boolean;
  title: string;
  description: string;
  action: string;
  preference?: ConfirmationPreference;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
  testID?: string;
  bottomSheet?: boolean;
}) {
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const cancel = () => t("sessions.sidebar.dialogs.cancel");
  const neverAsk = () => t("sessions.sidebar.dialogs.neverAsk");
  const pressed = () => props.preference?.showDeletionDialog === false;
  const actions = () => (
    <>
      <View
        testID={id("cancel")}
        role="button"
        accessibilityLabel={cancel()}
        onPress={props.onCancel}
        class={`${BUTTON} border border-border text-foreground hover:bg-interactive-hover/50`}
      >
        <Text>{cancel()}</Text>
      </View>
      <View
        testID={id("confirm")}
        role="button"
        accessibilityLabel={props.action}
        onPress={() => void props.onConfirm()}
        class={`${BUTTON} bg-destructive text-destructive-foreground hover:bg-destructive/90`}
      >
        <Text>{props.action}</Text>
      </View>
    </>
  );

  return (
    <Dialog open={props.open} onOpenChange={(open) => { if (!open) props.onCancel(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        showCloseButton={false}
        sheet={props.bottomSheet}
        class={props.bottomSheet ? "max-w-[512px] p-0" : "max-w-[384px] p-0"}
        layerStyle={{ direction: direction() }}
      >
        <OverlayScroll fitContent class="shrink" scrollClass="w-full"
          contentClass={props.bottomSheet ? "gap-5 p-4" : "gap-5 p-5"} rtl={direction() === "rtl"}>
          <DialogHeader testID={id("header")}>
            <DialogTitle testID={id("title")}>{props.title}</DialogTitle>
            <DialogDescription testID={id("description")} class={props.bottomSheet ? "text-start" : "text-center sm:text-start"}>{props.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter
            testID={id("footer")}
            class={props.preference ? (props.bottomSheet ? "w-full" : "w-full sm:items-center sm:justify-between") : undefined}
          >
            {props.preference ? (
              <>
                <View
                  testID={id("never-ask")}
                  role="button"
                  accessibilityLabel={neverAsk()}
                  accessibilityState={{ pressed: pressed() }}
                  onPress={() => props.preference?.setShowDeletionDialog(pressed())}
                  class={`flex-row items-center gap-1.5 text-[13.5px] leading-[20px] text-muted-foreground transition-colors hover:text-foreground ${FOCUS_FILL}`}
                >
                  <Image
                    src={icons[pressed() ? "checkbox" : "checkbox-blank"]}
                    accessibilityElementsHidden
                    class={pressed() ? "size-4 shrink-0 tint-current text-primary" : "size-4 shrink-0 tint-current"}
                  />
                  <Text>{neverAsk()}</Text>
                </View>
                <View testID={id("actions")} class="flex-row items-center gap-2">{actions()}</View>
              </>
            ) : actions()}
          </DialogFooter>
        </OverlayScroll>
      </DialogContent>
    </Dialog>
  );
}

const sessionAction = (archived: boolean) => archived
  ? t("sessions.sidebar.bulkActions.delete")
  : t("sessions.sidebar.bulkActions.archive");

function sessionDescription(value: DeleteSessionConfirmState) {
  const sessionTitle = value?.session.title || t("sessions.sidebar.session.untitled");
  const count = value?.descendantIds.length ?? 0;
  if (value?.archivedBucket) {
    if (count === 0) return t("sessions.sidebar.dialogs.deleteSession.single", { sessionTitle });
    if (count === 1) return t("sessions.sidebar.dialogs.deleteSession.withOneSubtask", { sessionTitle, count });
    return t("sessions.sidebar.dialogs.deleteSession.withManySubtasks", { sessionTitle, count });
  }
  if (count === 0) return t("sessions.sidebar.dialogs.archiveSession.single", { sessionTitle });
  if (count === 1) return t("sessions.sidebar.dialogs.archiveSession.withOneSubtask", { sessionTitle, count });
  return t("sessions.sidebar.dialogs.archiveSession.withManySubtasks", { sessionTitle, count });
}

export function SessionDeleteConfirmDialog(props: SessionDeleteConfirmDialogProps) {
  const archived = () => props.value?.archivedBucket === true;
  return (
    <ConfirmationDialog
      testID={props.testID}
      bottomSheet={props.bottomSheet}
      open={props.value !== null}
      title={archived() ? t("sessions.sidebar.dialogs.deleteSession.title") : t("sessions.sidebar.dialogs.archiveSession.title")}
      description={sessionDescription(props.value)}
      action={sessionAction(archived())}
      preference={props}
      onCancel={() => props.setValue(null)}
      onConfirm={props.onConfirm}
    />
  );
}

function bulkTitle(archived: boolean, count: number) {
  if (archived) {
    return count === 1 ? t("sessions.sidebar.dialogs.deleteSession.title") : t("sessions.sidebar.dialogs.deleteSessions.title");
  }
  return count === 1 ? t("sessions.sidebar.dialogs.archiveSession.title") : t("sessions.sidebar.dialogs.archiveSessions.title");
}

function bulkDescription(archived: boolean, count: number) {
  if (archived) {
    return count === 1
      ? t("sessions.sidebar.dialogs.deleteSessions.singleDescription", { count })
      : t("sessions.sidebar.dialogs.deleteSessions.pluralDescription", { count });
  }
  return count === 1
    ? t("sessions.sidebar.dialogs.archiveSessions.singleDescription", { count })
    : t("sessions.sidebar.dialogs.archiveSessions.pluralDescription", { count });
}

export function BulkSessionDeleteConfirmDialog(props: BulkSessionDeleteConfirmDialogProps) {
  const archived = () => props.value?.archivedBucket === true;
  const count = () => props.value?.sessionCount ?? 0;
  return (
    <ConfirmationDialog
      testID={props.testID}
      bottomSheet={props.bottomSheet}
      open={props.value !== null}
      title={bulkTitle(archived(), count())}
      description={bulkDescription(archived(), count())}
      action={sessionAction(archived())}
      preference={props}
      onCancel={() => props.setValue(null)}
      onConfirm={props.onConfirm}
    />
  );
}

function folderDescription(value: DeleteFolderConfirmState) {
  const folderName = value?.folderName ?? "";
  const count = value?.subFolderCount ?? 0;
  if (count > 0) {
    return count === 1
      ? t("sessions.sidebar.dialogs.deleteFolder.withOneSubfolder", { folderName, count })
      : t("sessions.sidebar.dialogs.deleteFolder.withManySubfolders", { folderName, count });
  }
  return (value?.sessionCount ?? 0) > 0
    ? t("sessions.sidebar.dialogs.deleteFolder.withContentsNoSubfolders", { folderName })
    : t("sessions.sidebar.dialogs.deleteFolder.single", { folderName });
}

export function FolderDeleteConfirmDialog(props: FolderDeleteConfirmDialogProps) {
  return (
    <ConfirmationDialog
      testID={props.testID}
      bottomSheet={props.bottomSheet}
      open={props.value !== null}
      title={t("sessions.sidebar.dialogs.deleteFolder.title")}
      description={folderDescription(props.value)}
      action={sessionAction(true)}
      onCancel={() => props.setValue(null)}
      onConfirm={props.onConfirm}
    />
  );
}
