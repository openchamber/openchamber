import { effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { SPACE_ACTION_TEXT } from "@/components/session/spaces/spaceActionText";
import type { SpaceAction } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { rowTooltip } from "./row-tooltip";
import { SpaceStatusLines } from "./space-status";
import type { SpaceStatusLinesProps } from "./space-status";
import { toast } from "./toast";

const ACTION_ICON = {
  start: "play",
  stop: "stop",
  restart_opencode: "refresh",
  restart: "restart",
  setup: "terminal-box",
  remove: "delete-bin",
} satisfies Record<SpaceAction, IconName>;

export type SpaceMenuActions = {
  actions: readonly SpaceAction[];
  applicable: boolean;
  busy: boolean;
  unavailable: (action: SpaceAction) => boolean;
};

const NO_ACTIONS: SpaceMenuActions = { actions: [], applicable: false, busy: false, unavailable: () => false };

export type SpaceActionHandlers = {
  menu?: SpaceMenuActions;
  onApply?: (spaceId: string) => void;
  onAccess?: (spaceId: string) => void;
  onPick?: (spaceId: string, action: SpaceAction) => void;
};

export type SpaceMenuSlots = {
  Item: (props: { className?: string; disabled?: boolean; onClick?: () => void; children?: JSX.Element; testID?: string }) => JSX.Element;
  Separator: (props: { testID?: string }) => JSX.Element;
};

type SpaceMenuItem = "apply" | SpaceAction;

export type SpaceMenuItemsProps = SpaceActionHandlers & {
  spaceId: string;
  slots: SpaceMenuSlots;
  omit?: readonly SpaceMenuItem[];
  testID?: string;
};

export function SpaceMenuItems(props: SpaceMenuItemsProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return () => {
    const { Item, Separator } = props.slots;
    const omit = props.omit ?? [];
    const menu = props.menu ?? NO_ACTIONS;
    const actions = menu.actions.filter((action) => !omit.includes(action));
    return (
      <>
        {menu.applicable && !omit.includes("apply") ? (
          <Item testID={part("apply")} disabled={menu.busy} onClick={() => props.onApply?.(props.spaceId)}>
            <Icon name="git-merge" class="h-4 w-4" />
            <Text>{t("spaces.actions.apply")}</Text>
          </Item>
        ) : null}
        <Item testID={part("access")} onClick={() => props.onAccess?.(props.spaceId)}>
          <Icon name="key" class="h-4 w-4" />
          <Text>{t("spaces.actions.access")}</Text>
        </Item>
        {actions.map((action) => (
          <>
            {action === "remove" || action === actions[0] ? <Separator /> : null}
            <Item
              testID={part(action)}
              className={action === "remove" ? "text-destructive" : undefined}
              disabled={menu.busy || menu.unavailable(action)}
              onClick={() => props.onPick?.(props.spaceId, action)}
            >
              <Icon name={ACTION_ICON[action]} class="h-4 w-4" />
              <Text>{t(SPACE_ACTION_TEXT[action])}</Text>
            </Item>
          </>
        ))}
      </>
    );
  };
}

const DROPDOWN_SLOTS: SpaceMenuSlots = {
  Item: (props) => (
    <DropdownMenuItem testID={props.testID} class={props.className} disabled={props.disabled} onSelect={props.onClick}>
      {props.children}
    </DropdownMenuItem>
  ),
  Separator: () => <DropdownMenuSeparator />,
};

export type SpaceActionsMenuProps = SpaceActionHandlers & {
  spaceId: string;
  label: string;
  className: string;
  omit?: readonly SpaceMenuItem[];
  testID?: string;
};

export function SpaceActionsMenu(props: SpaceActionsMenuProps) {
  return (
    <DropdownMenu
      testID={props.testID ? `${props.testID}-menu` : undefined}
      align="end"
      contentClass="min-w-[200px]"
      trigger={
        <View
          testID={props.testID}
          role="button"
          class={props.className}
          accessibilityLabel={t("spaces.actions.menuAria", { label: props.label })}
          tooltip={rowTooltip(t("spaces.actions.menu"))}
        >
          <Icon name="more-2" class="h-4 w-4" />
        </View>
      }
    >
      <SpaceMenuItems
        testID={props.testID}
        spaceId={props.spaceId}
        slots={DROPDOWN_SLOTS}
        omit={props.omit}
        menu={props.menu}
        onApply={props.onApply}
        onAccess={props.onAccess}
        onPick={props.onPick}
      />
    </DropdownMenu>
  );
}

export type SpaceActionsSheetProps = SpaceActionHandlers & {
  spaceId?: string | null;
  name?: string;
  status?: Omit<SpaceStatusLinesProps, "spaceId" | "className" | "hideStopped">;
  onClose?: () => void;
  testID?: string;
};

export function SpaceActionsSheet(props: SpaceActionsSheetProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const spaceId = () => props.spaceId ?? null;
  const menu = () => props.menu ?? NO_ACTIONS;
  const close = () => props.onClose?.();
  return (
    <MobileOverlayPanel testID={props.testID} open={spaceId() !== null} title={props.name ?? t("spaces.actions.menu")} onClose={close}>
      {() => {
        const id = spaceId();
        return id ? <SpaceStatusLines {...props.status} spaceId={id} className="px-2 pb-2" onAction={close} /> : null;
      }}
      {spaceId() && menu().applicable ? (
        <MobileSheetRow
          testID={part("apply")}
          icon="git-merge"
          disabled={menu().busy}
          onPress={() => {
            const id = spaceId();
            close();
            if (id) props.onApply?.(id);
          }}
          label={t("spaces.actions.apply")}
        />
      ) : null}
      {spaceId() ? (
        <MobileSheetRow
          testID={part("access")}
          icon="key"
          onPress={() => {
            const id = spaceId();
            close();
            if (id) props.onAccess?.(id);
          }}
          label={t("spaces.actions.access")}
        />
      ) : null}
      {spaceId()
        ? menu().actions.map((action) => (
            <MobileSheetRow
              testID={part(action)}
              icon={ACTION_ICON[action]}
              destructive={action === "remove"}
              disabled={menu().busy || menu().unavailable(action)}
              onPress={() => {
                const id = spaceId();
                close();
                if (id) props.onPick?.(id, action);
              }}
              label={t(SPACE_ACTION_TEXT[action])}
            />
          ))
        : null}
    </MobileOverlayPanel>
  );
}

export type SpaceDeleteUnsaved = { failed: number; tooLarge: readonly string[] };

export type SpaceDeleteDialogProps = {
  spaceId?: string | null;
  name?: string;
  unsaved?: SpaceDeleteUnsaved | null;
  applicable?: boolean;
  archivedNotice?: string | null;
  onArchivedNoticeShown?: () => void;
  onClose?: () => void;
  onConfirm?: (spaceId: string, options: { deleteUnsavedChats: boolean }) => void;
  onApplyFirst?: (spaceId: string) => void;
  testID?: string;
};

export function SpaceDeleteDialog(props: SpaceDeleteDialogProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const lastShown = signal({ name: props.name ?? "", unsaved: props.unsaved ?? null, applicable: props.applicable === true });

  effect(() => {
    const name = props.archivedNotice ?? null;
    if (name === null) return;
    props.onArchivedNoticeShown?.();
    const text = t("spaces.archive.notice", { name });
    if (snapshot(useUIStore).isMobile) {
      toast.success(text);
      return;
    }
    toast.success(text, {
      action: {
        label: t("spaces.archive.noticeOpen"),
        onClick: () => {
          snapshot(useUIStore).setSettingsDialogOpen(false);
          snapshot(useUIStore).setArchivePageOpen(true);
        },
      },
    });
  });

  effect(() => {
    if (props.spaceId == null) return;
    lastShown.set({ name: props.name ?? "", unsaved: props.unsaved ?? null, applicable: props.applicable === true });
  });

  const shown = () => lastShown();
  const open = () => props.spaceId != null;
  const close = () => props.onClose?.();
  const confirm = () => {
    const id = props.spaceId;
    if (!id) return;
    const deleteUnsavedChats = props.unsaved != null;
    close();
    props.onConfirm?.(id, { deleteUnsavedChats });
  };
  const applyFirst = () => {
    const id = props.spaceId;
    if (!id) return;
    close();
    props.onApplyFirst?.(id);
  };
  const title = () => t("spaces.delete.title", { name: shown().name });
  const lines = () => {
    const current = shown();
    if (!current.unsaved) return [t("spaces.delete.body")];
    return [
      ...(current.unsaved.failed > 0 || current.unsaved.tooLarge.length === 0 ? [t("spaces.delete.chatsNotSaved", { name: current.name })] : []),
      ...current.unsaved.tooLarge.map((chatTitle) => t("spaces.delete.chatTooLarge", { title: chatTitle })),
    ];
  };
  const buttons = () => (
    <View class="w-full flex-row justify-end gap-2">
      {shown().applicable ? (
        <Button testID={part("apply-first")} variant="outline" size="sm" class="me-auto" onPress={applyFirst} label={t("spaces.delete.applyFirst")} />
      ) : null}
      <Button testID={part("cancel")} variant="outline" size="sm" onPress={close} label={t("spaces.delete.cancel")} />
      <Button
        testID={part("confirm")}
        variant="destructive"
        size="sm"
        onPress={confirm}
        label={shown().unsaved ? t("spaces.delete.deleteAnyway") : t("spaces.delete.confirm")}
      />
    </View>
  );

  return () =>
    isMobile() ? (
      <MobileOverlayPanel testID={props.testID} open={open()} title={title()} onClose={close} footer={buttons()}>
        <View class="flex-col gap-1 px-3 pb-4 pt-1">
          {lines().map((line) => <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{line}</Text>)}
        </View>
      </MobileOverlayPanel>
    ) : (
      <Dialog
        open={open()}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent testID={props.testID} class="max-w-md">
          <DialogHeader>
            <DialogTitle>{title()}</DialogTitle>
            <View class="flex-col gap-1">
              {lines().map((line) => <DialogDescription>{line}</DialogDescription>)}
            </View>
          </DialogHeader>
          <DialogFooter>{buttons()}</DialogFooter>
        </DialogContent>
      </Dialog>
    );
}
