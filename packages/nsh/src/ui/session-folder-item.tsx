import { cleanup, computed, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Input as BaseInput } from "nsh/base";

import { sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";

import { CollapsedActivityIndicator } from "./collapsed-activity-indicator";
import { FileTreeChevron } from "./file-tree-row-parts";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { reportFocus } from "../host/focus";
import { t } from "../lib/i18n";

export type SessionFolderItemProps<TSessionNode> = {
  folder: SessionFolder;
  displayName?: string;
  sessions: readonly TSessionNode[];
  memberCount?: number;
  projectLabel?: string;
  subFolderItems?: JSX.Element;
  isCollapsed: boolean;
  collapsedActivityState?: CollapsedActivityState;
  onToggle: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  children?: JSX.Element;
  renderBody?: boolean;
  groupDirectory?: string | null;
  projectId?: string | null;
  mobileVariant?: boolean;
  alwaysShowActions?: boolean;
  isRenaming?: boolean;
  renameDraft?: string;
  onRenameDraftChange?: (value: string) => void;
  onRenameSave?: () => void;
  onRenameCancel?: () => void;
  onHeaderLayout?: (bounds: { x: number; y: number; width: number; height: number }) => void;
  droppableRef?: (node: ViewRef | null) => void;
  isDropTarget?: boolean;
  onNewSession?: () => void;
  depth?: number;
  canExpand?: boolean;
  hideActions?: boolean;
  archivedBucket?: boolean;
  testID?: string;
};

const ACTION_BUTTON = "h-6 w-6 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-interactive-hover/50 focus-visible:ring-2 focus-visible:ring-ring";

export function SessionFolderItem<TSessionNode>(props: SessionFolderItemProps<TSessionNode>) {
  const localRenaming = signal(false);
  const localDraft = signal("");
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const externalRenaming = computed(() => props.isRenaming ?? false);
  const renaming = computed(() => externalRenaming() || localRenaming());
  const draft = () => (externalRenaming() ? props.renameDraft ?? "" : localDraft());
  const alwaysShowActions = () => props.alwaysShowActions ?? props.mobileVariant ?? false;
  const archived = () => props.archivedBucket ?? false;
  const dropTarget = () => props.isDropTarget ?? false;

  const startRename = () => {
    localDraft.set(props.folder.name);
    localRenaming.set(true);
  };

  const finishRename = () => {
    localRenaming.set(false);
    localDraft.set("");
  };

  const saveRename = () => {
    const trimmed = untracked(draft).trim();
    if (trimmed && trimmed !== props.folder.name) props.onRename(trimmed);
    if (externalRenaming()) props.onRenameSave?.();
    finishRename();
  };

  const cancelRename = () => {
    if (externalRenaming()) props.onRenameCancel?.();
    finishRename();
  };

  const changeDraft = (value: string) => {
    if (externalRenaming() && props.onRenameDraftChange) props.onRenameDraftChange(value);
    else localDraft.set(value);
  };

  let releaseEscape: (() => void) | null = null;
  const bindEscape = () => {
    if (releaseEscape) return;
    releaseEscape = keymap.bind("escape", cancelRename, { when: "always", forFocus: true, overFocused: true });
  };
  const unbindEscape = () => {
    releaseEscape?.();
    releaseEscape = null;
  };
  cleanup(unbindEscape);

  const name = () => props.displayName ?? props.folder.name;
  const count = () => props.memberCount ?? props.sessions.length;

  const renameForm = () => {
    const opened = signal(false);
    const report = reportFocus("input", { value: draft });
    return <View testID={partID("rename")} class="min-w-0 flex-1 flex-row items-center gap-1" onFocusIn={bindEscape} onFocusOut={unbindEscape}>
      <BaseInput
        ref={report.ref}
        testID={partID("rename-input")}
        value={draft()}
        autoFocus
        selectTextOnFocus={externalRenaming() && !opened()}
        onFocus={report.onFocus}
        onBlur={() => { opened.set(true); report.onBlur(); }}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={t("sessions.sidebar.folderItem.namePlaceholder")}
        accessibilityLabel={t("sessions.sidebar.folderItem.namePlaceholder")}
        onChange={({ value }) => changeDraft(value)}
        onSubmit={saveRename}
        submitBehavior="submit"
        class="min-w-0 flex-1 bg-transparent text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground placeholder:text-muted-foreground"
      />
      <View testID={partID("rename-save")} role="button" onPress={saveRename} class="shrink-0 text-muted-foreground hover:text-foreground">
        <Icon name="check" class="size-4" />
      </View>
      <View testID={partID("rename-cancel")} role="button" onPress={cancelRename} class="shrink-0 text-muted-foreground hover:text-foreground">
        <Icon name="close" class="size-4" />
      </View>
    </View>;
  };

  const label = () => (
    <View class="min-w-0 flex-1 flex-row items-center gap-1.5">
      <Tooltip testID={partID("name-tooltip")} content={name()} side="top" sideOffset={6} class="max-w-xs" triggerClass="min-w-0 shrink">
        <Text testID={partID("name")} class={`min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium ${dropTarget() ? "text-primary" : "text-oc-group-label"}`}>
          {name()}
        </Text>
      </Tooltip>
      <Text testID={partID("count")} class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{`• ${count()}`}</Text>
      {props.projectLabel ? <Text class="min-w-0 shrink truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.projectLabel}</Text> : null}
      {props.collapsedActivityState ? <CollapsedActivityIndicator state={props.collapsedActivityState} /> : null}
    </View>
  );

  const actions = () => {
    const folderName = props.folder.name;
    const onNewSession = props.onNewSession;
    return (
      <View
        testID={partID("actions")}
        class={`absolute end-0.5 top-0 bottom-0 z-10 flex-row items-center gap-0.5 ${alwaysShowActions() ? "opacity-100" : "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-has-focus-visible:opacity-100 group-has-focus-visible:pointer-events-auto"}`}
      >
        {!archived() && onNewSession ? (
          <View
            testID={partID("new-session")}
            role="button"
            accessibilityLabel={t("sessions.sidebar.folderItem.newSessionAria", { folderName })}
            tooltip={<Text>{t("sessions.sidebar.project.actions.newSession")}</Text>}
            onPress={onNewSession}
            class={`${ACTION_BUTTON} hover:text-foreground`}
          >
            <Icon name="add" class="h-3.5 w-3.5" />
          </View>
        ) : null}
        {!archived() ? (
          <View
            testID={partID("rename-start")}
            role="button"
            accessibilityLabel={t("sessions.sidebar.folderItem.renameAria", { folderName })}
            onPress={startRename}
            class={`${ACTION_BUTTON} hover:text-foreground`}
          >
            <Icon name="pencil-ai" class="h-3 w-3" />
          </View>
        ) : null}
        <View
          testID={partID("delete")}
          role="button"
          accessibilityLabel={
            archived()
              ? t("sessions.sidebar.folderItem.deleteArchivedInFolderAria", { folderName })
              : t("sessions.sidebar.folderItem.deleteFolderAria", { folderName })
          }
          onPress={props.onDelete}
          class={`${ACTION_BUTTON} hover:text-destructive`}
        >
          <Icon name="delete-bin" class="h-3 w-3" />
        </View>
      </View>
    );
  };

  return () => {
    const canExpand = props.canExpand ?? true;
    const toggleable = !renaming() && canExpand;
    const folderName = props.folder.name;
    const reserve = archived()
      ? alwaysShowActions() ? "pe-7" : "group-hover:pe-7 group-has-focus-visible:pe-7"
      : alwaysShowActions() ? "pe-20" : "group-hover:pe-20 group-has-focus-visible:pe-20";
    const showBody = !props.isCollapsed && (props.renderBody ?? true);
    return (
      <View testID={props.testID} class="flex-col">
        <TooltipPressable
          testID={partID("header")}
          role={toggleable ? "button" : undefined}
          focusable={toggleable}
          accessibilityLabel={
            toggleable
              ? props.isCollapsed
                ? t("sessions.sidebar.folderItem.expandAria", { folderName })
                : t("sessions.sidebar.folderItem.collapseAria", { folderName })
              : undefined
          }
          onPress={toggleable ? props.onToggle : undefined}
          ref={(node) => props.droppableRef?.(node)}
          onLayout={props.onHeaderLayout ? ({ bounds }) => props.onHeaderLayout?.({ x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width, height: bounds.size.height }) : undefined}
          style={{ paddingStart: Number.parseFloat(sessionTreeRowPaddingLeft(props.depth ?? 0)) }}
          class={`group relative min-w-0 flex-row items-center justify-between gap-1.5 rounded-[6px] py-1 ${dropTarget() ? "bg-primary/10 ring-1 ring-inset ring-primary/30" : ""}`}
        >
          <View class={`min-w-0 flex-1 flex-row items-center gap-0.5 ${reserve}`}>
            {canExpand ? <FileTreeChevron expanded={!props.isCollapsed} /> : <View class="size-3.5 shrink-0" />}
            <Icon
              name={props.isCollapsed ? "folder" : "folder-open"}
              class={`mx-px h-3 w-3 shrink-0 ${dropTarget() ? "text-primary" : "text-muted-foreground"}`}
            />
            {renaming() ? renameForm() : label()}
          </View>
          {!renaming() && (!(props.hideActions ?? false) || archived()) ? actions() : null}
        </TooltipPressable>
        {showBody ? (
          <View testID={partID("body")} class="pb-1">
            {props.subFolderItems}
            {props.sessions.length > 0 ? (
              props.children
            ) : props.subFolderItems ? null : (
              <Text testID={partID("empty")} class="py-1 ps-1.5 text-start text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {t("sessions.sidebar.folderItem.emptyFolder")}
              </Text>
            )}
          </View>
        ) : null}
      </View>
    );
  };
}
