import { cleanup, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { TooltipContent } from "./tooltip";

export type BulkActionBarProps = {
  selectedCount: number;
  scopeKey: string | null;
  scopeFolders: SessionFolder[];
  archivedBucket: boolean;
  onMoveToFolder: (folderId: string) => void;
  onCreateFolderAndMove: () => void;
  onRemoveFromFolder: () => void;
  canFileSelection: boolean;
  canRemoveFromFolder: boolean;
  onRestore: () => void;
  showMarkDone: boolean;
  canMarkDone: boolean;
  unavailable?: string | null;
  onMarkDone: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onDone: () => void;
  defaultFolderMenuOpen?: boolean;
  testID?: string;
};

const BUTTON = "flex-row size-7 shrink-0 items-center justify-center rounded-[7px] focus-visible:bg-interactive-hover disabled:pointer-events-none disabled:opacity-40";
const NORMAL = "text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground";
const DELETE = "text-destructive hover:bg-destructive/10";
const touch = platform.idiom === "phone" || platform.idiom === "pad";

function ActionButton(props: {
  testID?: string;
  label: string;
  icon: IconName;
  disabled?: boolean;
  destructive?: boolean;
  menuOpen?: boolean;
  onPress?: () => void;
}) {
  const tooltip = signal<"hover" | "keyboard" | "hold" | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(timer);
    tooltip.set(null);
  };
  const blocked = () => props.disabled || props.menuOpen;
  cleanup(() => clearTimeout(timer));
  effect(() => {
    if (blocked()) close();
  });
  effect(() => {
    if (blocked()) return;
    if (tooltip() === "keyboard") return keymap.bind("escape", close, { forFocus: true, overFocused: true });
    if (tooltip() === "hover") return keymap.bind("escape", close, { when: "always" });
  });

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled, expanded: props.menuOpen, hasPopup: props.menuOpen !== undefined || undefined }}
      disabled={props.disabled}
      focusable={!props.disabled}
      class={`${BUTTON} ${props.destructive ? DELETE : NORMAL}`}
      onPress={props.onPress ? () => {
        close();
        props.onPress?.();
      } : undefined}
      onFocus={() => {
        if (!blocked() && inputModality() === "keyboard") tooltip.set("keyboard");
      }}
      onBlur={() => {
        if (tooltip() === "keyboard") close();
      }}
      delayLongPress={touch ? 600 : undefined}
      onLongPress={touch ? () => {
        if (!blocked()) tooltip.set("hold");
      } : undefined}
      onPressUp={touch ? () => {
        if (tooltip() !== "hold") return;
        clearTimeout(timer);
        timer = setTimeout(close, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="bottom"
          sideOffset={4}
          delay={400}
          disabled={blocked()}
          open={!blocked() && tooltip() !== null}
          onOpenChange={(open) => {
            if (!blocked() && (tooltip() === null || tooltip() === "hover")) tooltip.set(open ? "hover" : null);
          }}
        >
          <Text>{props.label}</Text>
        </TooltipContent>
      }
    >
      <Image src={icons[props.icon]} accessibilityElementsHidden class="size-4 shrink-0 tint-current" />
    </View>
  );
}

function FolderMenu(props: BulkActionBarProps) {
  const open = signal(props.defaultFolderMenuOpen ?? false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const createLabel = () => t("sessions.sidebar.folders.newFolderEllipsis");
  const removeLabel = () => t("sessions.sidebar.folders.removeFromFolder");
  const emptyLabel = () => t("sessions.sidebar.folders.none");

  return (
    <DropdownMenu
      open={open()}
      onOpenChange={(next) => open.set(next)}
      align="end"
      contentClass="min-w-[180px]"
      trigger={
        <ActionButton
          testID={id("move")}
          label={t("sessions.sidebar.bulkActions.moveToFolder")}
          icon="folder"
          menuOpen={open()}
        />
      }
    >
      {props.scopeFolders.length === 0 ? (
        <DropdownMenuItem testID={id("no-folders")} disabled class="text-muted-foreground" label={emptyLabel()} accessibilityLabel={emptyLabel()} />
      ) : props.scopeFolders.map((folder) => (
        <DropdownMenuItem
          testID={id(`folder-${folder.id}`)}
          accessibilityLabel={folder.name}
          onSelect={() => props.onMoveToFolder(folder.id)}
        >
          <Text class="min-w-0 flex-1 truncate text-start" style={{ writingDirection: "auto" }}>{folder.name}</Text>
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator testID={id("separator")} />
      <DropdownMenuItem testID={id("create")} accessibilityLabel={createLabel()} onSelect={props.onCreateFolderAndMove}>
        <Image src={icons.add} accessibilityElementsHidden class="me-1 size-3.5 shrink-0 tint-current text-muted-foreground" />
        <Text>{createLabel()}</Text>
      </DropdownMenuItem>
      {props.canRemoveFromFolder ? (
        <DropdownMenuItem
          testID={id("remove")}
          accessibilityLabel={removeLabel()}
          onSelect={props.onRemoveFromFolder}
          class="text-destructive focus:text-destructive"
        >
          <Image src={icons.close} accessibilityElementsHidden class="me-1 size-3.5 shrink-0 tint-current text-destructive" />
          <Text>{removeLabel()}</Text>
        </DropdownMenuItem>
      ) : null}
    </DropdownMenu>
  );
}

export function BulkActionBar(props: BulkActionBarProps) {
  const selected = () => props.selectedCount > 0 && !props.unavailable;
  const canMove = () => selected() && Boolean(props.scopeKey) && !props.archivedBucket && props.canFileSelection;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="flex-row shrink-0 items-center gap-1 border-b border-border px-2.5 py-1.5 antialiased">
      <Text class={`text-[13.5px] leading-[20px] text-muted-foreground ${props.unavailable ? "shrink" : "shrink-0 whitespace-nowrap"}`}>
        {t("sessions.sidebar.bulkActions.selectedCount", { count: props.selectedCount })}
        {props.unavailable ? <Text class="ps-1 whitespace-normal">{props.unavailable}</Text> : null}
      </Text>
      <View class="ms-auto flex-row shrink-0 items-center gap-0.5">
        {canMove() ? <FolderMenu {...props} /> : null}
        {props.archivedBucket ? (
          <ActionButton
            testID={id("restore")}
            label={t("sessions.sidebar.bulkActions.restore")}
            icon="inbox-unarchive"
            onPress={props.onRestore}
            disabled={!selected()}
          />
        ) : null}
        {props.showMarkDone ? (
          <ActionButton
            testID={id("mark")}
            label={t("sessions.sidebar.session.work.markDone")}
            icon="check"
            onPress={props.onMarkDone}
            disabled={!props.canMarkDone}
          />
        ) : null}
        {props.archivedBucket ? null : (
          <ActionButton
            testID={id("archive")}
            label={t("sessions.sidebar.bulkActions.archive")}
            icon="archive"
            onPress={props.onArchive}
            disabled={!selected()}
          />
        )}
        <ActionButton
          testID={id("delete")}
          label={t("sessions.sidebar.bulkActions.delete")}
          icon="delete-bin"
          onPress={props.onDelete}
          disabled={!selected()}
          destructive
        />
        <ActionButton
          testID={id("done")}
          label={t("sessions.sidebar.header.actions.exitSelection")}
          icon="close"
          onPress={props.onDone}
        />
      </View>
    </View>
  );
}
