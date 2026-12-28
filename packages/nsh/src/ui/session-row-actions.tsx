import { computed, platform, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { resolveSessionRowActionLayout } from "@/components/session/sidebar/sessions/sessionRowLayout";
import type { Session } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { shiftKeyHeld } from "../state/shift-key-held";
import { cx } from "./class-names";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { QuickSessionAction } from "./quick-session-action";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type SessionRowActionsProps = {
  layout: ReturnType<typeof resolveSessionRowActionLayout>;
  session: Session;
  sessionTitle: string;
  archivedBucket: boolean;
  isCurrentSession: boolean;
  isTimelineRow: boolean;
  isOneLineTimelineRow: boolean;
  alwaysShowActions: boolean;
  isVSCode: boolean;
  isInWork: boolean;
  toggleWork: () => void;
  setOpenSidebarMenuKey: (key: string | null) => void;
  handleDeleteSession: (session: Session, source?: { archivedBucket?: boolean; hardDelete?: boolean; skipConfirm?: boolean }) => void;
  isMenuOpen: boolean;
  isSessionMenuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onMenuOpenChangeComplete: (open: boolean) => void;
  menuContent: JSX.Element;
  archiveShortcut?: string;
  openSessionInEditor?: (sessionId: string, title: string) => void;
  testID?: string;
};

const BUTTON = "max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover";
const TOOLTIP_DELAY = 400;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const INSET = {
  "inset-e-1": "end-1",
  "inset-e-[calc(1.625rem*var(--padding-scale,1))]": "end-[1.625rem]",
  "inset-e-[calc(2.625rem*var(--padding-scale,1))]": "end-[2.625rem]",
} satisfies Record<SessionRowActionsProps["layout"]["actionsInsetClass"], string>;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

/** The shared row layout's classes in NSH's variants: NSH has no `[...]` selectors. */
export const sessionRowClasses = (classes: string) => classes.replaceAll("group-has-[:focus-visible]:", "group-has-focus-visible:");

export function SessionRowActions(props: SessionRowActionsProps) {
  const id = props.testID;
  const noop = () => undefined;

  const layout = () => props.layout;
  const showWork = computed(() => layout().showWorkAction);
  const showArchive = computed(() => layout().showQuickArchiveAction);
  const showEditor = computed(() => layout().showOpenInEditorAction);
  const showMenu = computed(() => props.alwaysShowActions || touch || props.isMenuOpen);
  const reveal = () => sessionRowClasses(layout().revealOnHoverClass);
  const workActionLabel = () => props.isInWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track");
  const placement = () => props.isTimelineRow && !props.isOneLineTimelineRow ? "top-1.5 h-5" : "top-1/2 -translate-y-1/2";
  const visibility = () => props.isSessionMenuOpen
      ? "opacity-100"
      : props.alwaysShowActions && !props.isVSCode
        ? "opacity-100"
        : cx("opacity-0", reveal());

    return (
      <View testID={id} class={cx("absolute z-10 flex-row items-center gap-0.5", INSET[layout().actionsInsetClass], placement(), visibility())}>
        {showWork() ? (
          <Tooltip content={<Text>{workActionLabel()}</Text>} side="top" sideOffset={6} delay={TOOLTIP_DELAY} apart renderTrigger={(bindings) => (
            <TooltipPressable
              {...bindings}
              testID={part(id, "work")}
              role="button"
              accessibilityLabel={workActionLabel()}
              onPress={() => props.toggleWork()}
              class={cx(BUTTON, layout().actionButtonSizeClass, props.isInWork ? "text-status-success" : "text-muted-foreground hover:text-foreground")}
            >
              <Icon name={props.isInWork ? "check" : "eye"} class={props.isInWork ? layout().checkIconSizeClass : layout().actionIconSizeClass} />
            </TooltipPressable>
          )} />
        ) : null}
        {showArchive() ? (
          <QuickSessionAction
            shiftHeld={shiftKeyHeld()}
            archiveLabel={t("sessions.sidebar.bulkActions.archive")}
            shortcut={props.isCurrentSession ? props.archiveShortcut : undefined}
            deleteLabel={t("sessions.sidebar.bulkActions.delete")}
            buttonSizeClass={layout().actionButtonSizeClass}
            iconSizeClass={layout().actionIconSizeClass}
            onPointerDown={noop}
            onMouseDown={noop}
            onArchive={() => {
              props.setOpenSidebarMenuKey(null);
              props.handleDeleteSession(props.session, { archivedBucket: props.archivedBucket });
            }}
            onDelete={() => {
              props.setOpenSidebarMenuKey(null);
              props.handleDeleteSession(props.session, { archivedBucket: props.archivedBucket, hardDelete: true, skipConfirm: true });
            }}
          />
        ) : null}
        {showEditor() ? (
          <Tooltip content={<Text>{t("sessions.sidebar.session.actions.openInEditor")}</Text>} side="top" sideOffset={6} delay={TOOLTIP_DELAY} apart renderTrigger={(bindings) => (
            <TooltipPressable
              {...bindings}
              testID={part(id, "open-in-editor")}
              role="button"
              accessibilityLabel={t("sessions.sidebar.session.actions.openInEditor")}
              onPress={() => props.openSessionInEditor?.(props.session.id, props.sessionTitle)}
              class={cx(BUTTON, "text-muted-foreground hover:text-foreground", layout().actionButtonSizeClass)}
            >
              <Icon name="external-link" class={layout().actionIconSizeClass} />
            </TooltipPressable>
          )} />
        ) : null}
        {showMenu() ? (
          <DropdownMenu
            testID={part(id, "menu")}
            align="end"
            contentClass="min-w-[180px]"
            open={props.isMenuOpen}
            onOpenChange={(open) => {
              props.onMenuOpenChange(open);
              props.onMenuOpenChangeComplete(open);
            }}
            trigger={
              <View
                testID={part(id, "menu-button")}
                role="button"
                accessibilityLabel={t("sessions.sidebar.session.menu.label")}
                class={cx(
                  BUTTON,
                  "text-muted-foreground hover:text-foreground",
                  !props.alwaysShowActions && !touch ? "hidden" : "",
                  !props.alwaysShowActions
                    ? props.isSessionMenuOpen
                      ? "h-4 w-4 opacity-100"
                      : cx("h-4 w-4 opacity-0", reveal())
                    : "h-6 w-6 opacity-100",
                )}
              >
                <Icon name="more-2" class={layout().actionIconSizeClass} />
              </View>
            }
          >
            {props.menuContent}
          </DropdownMenu>
        ) : null}
      </View>
    );
}
