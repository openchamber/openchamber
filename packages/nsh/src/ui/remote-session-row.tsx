import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { NodeMark } from "@/lib/locations/nodes-store";
import type { Session } from "@/lib/opencode/model";
import { resolveGlobalSessionDirectory } from "@/stores/globalSessionStructure";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Icon } from "./icon";
import { SidebarRowMarkTooltip as RowMarkTooltip } from "./sidebar-row-mark-tooltip";
import { TooltipContent } from "./tooltip";

export type RemoteSessionMachine = Pick<NodeMark, "id" | "name" | "reach">;

export type RemoteSessionRowProps = {
  row: Extract<SessionSidebarRow, { kind: "remote-session" }>;
  renderRow?: (row: SessionSidebarRow) => JSX.Element;
  onOpened?: () => void;
  machine?: RemoteSessionMachine | null;
  cached?: Session | null;
  selected?: boolean;
  openSessionOnMachine?: (sessionId: string, machineId: string) => Promise<boolean>;
  testID?: string;
};

const DISABLED_ITEMS = [
  "sessions.sidebar.session.menu.rename",
  "sessions.sidebar.session.menu.pin",
  "sessions.sidebar.session.work.markDone",
  "sessions.sidebar.bulkActions.archive",
  "sessions.sidebar.bulkActions.delete",
] as const;

export const remoteAsSessionRow = (row: RemoteSessionRowProps["row"], cached: Session, machineName: string): Extract<SessionSidebarRow, { kind: "session" }> => ({
  ...row,
  kind: "session",
  node: { session: cached, children: [], worktree: null },
  ownsWork: !cached.parentID,
  projectId: null,
  ownerProjectId: null,
  groupDirectory: resolveGlobalSessionDirectory(cached),
  ownerKey: null,
  selectionScopeKey: null,
  archived: Boolean(cached.time?.archived),
  renderContext: row.mixed ? "mixed-compact" : "project",
  secondaryMeta: { place: "machine", machineName },
});

export function RemoteSessionRow(props: RemoteSessionRowProps) {
  const menuOpen = signal(false);
  const hoveringMark = signal(false);
  const machine = () => (props.row.remote.serverId ? props.machine ?? null : null);
  const machineName = () => machine()?.name || props.row.remote.machineName;
  const reachable = () => machine()?.reach === "online";
  const title = () => props.cached?.title || props.row.remote.title;
  const machineLabel = () => t("sessions.sidebar.group.machineNamed", { machine: machineName() });
  const status = () =>
    reachable()
      ? t("sessions.sidebar.machines.remoteOpen", { machine: machineName() })
      : t("sessions.sidebar.machines.remoteOffline", { machine: machineName() });
  const paddingStart = () => Number.parseFloat(sessionTreeRowPaddingLeft(props.row.depth));
  const open = (): void => {
    const target = machine();
    if (menuOpen() || target?.reach !== "online" || !props.openSessionOnMachine) return;
    const onOpened = props.onOpened;
    void props.openSessionOnMachine(props.row.remote.id, target.id).then((opened) => {
      if (opened) onOpened?.();
    });
  };

  return () => {
    const cached = props.cached;
    if (cached && props.renderRow) {
      return props.renderRow(remoteAsSessionRow(props.row, cached, machineName()));
    }
    const id = props.testID;
    return (
      <ContextMenu
        open={menuOpen()}
        onOpenChange={menuOpen.set}
        triggerClass="min-w-0"
        trigger={
          <View
            testID={id}
            role="button"
            focusable
            accessibilityLabel={`${title()}, ${status()}`}
            accessibilityState={{ disabled: !reachable() }}
            onPress={open}
            captureKeys={["shift+f10"]}
            onKeyDown={({ key, modifiers }) => {
              if (key === "F10" && modifiers.shift && !modifiers.alt && !modifiers.control && !modifiers.platform) {
                menuOpen.set(true);
              }
            }}
            tooltip={
              <TooltipContent delay={500} disabled={hoveringMark() || menuOpen()}>
                <Text>{status()}</Text>
              </TooltipContent>
            }
            style={{ paddingStart: paddingStart() }}
            class={cx(
              "my-0.5 flex-row min-w-0 select-none items-center gap-1.5 rounded-md py-[5px] pe-2.5 focus-visible:ring-2 focus-visible:ring-ring",
              reachable() ? "cursor-pointer" : "cursor-default",
              reachable() && (props.selected ? "hover:bg-oc-selected-hover" : "hover:bg-interactive-hover/60"),
              props.selected && "bg-oc-selected text-interactive-selection-foreground",
            )}
          >
            <RowMarkTooltip
              label={machineLabel()}
              testID={id ? `${id}-tooltip` : undefined}
              renderTrigger={(bindings) => (
                <View
                  {...bindings}
                  testID={id ? `${id}-mark` : undefined}
                  onMouseEnter={() => hoveringMark.set(true)}
                  onMouseLeave={() => hoveringMark.set(false)}
                  class="size-3.5 shrink-0 items-center justify-center text-muted-foreground"
                >
                  <If when={!props.row.underMachine}>
                    <View
                      testID={id ? `${id}-icon` : undefined}
                      role="image"
                      accessibilityLabel={machineLabel()}
                      class="size-3"
                    >
                      <Icon name="server" class="h-3 w-3" />
                    </View>
                  </If>
                </View>
              )}
            />
            <Text
              testID={id ? `${id}-title` : undefined}
              class={cx(
                "min-w-0 flex-1 truncate whitespace-nowrap text-start text-[13.5px] leading-[20px]",
                !reachable()
                  ? "text-muted-foreground"
                  : props.selected === true
                    ? "text-oc-title-rest-selected"
                    : "text-oc-title-rest",
              )}
            >
              {title()}
            </Text>
            {reachable() ? null : (
              <Text
                testID={id ? `${id}-status` : undefined}
                class="min-w-0 max-w-[45%] shrink truncate whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground"
              >
                {status()}
              </Text>
            )}
          </View>
        }
      >
        <View testID={id ? `${id}-menu-status` : undefined} class="px-2 py-1">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{status()}</Text>
        </View>
        {DISABLED_ITEMS.map((key) => (
          <ContextMenuItem
            testID={id ? `${id}-menu-${key.split(".").pop()}` : undefined}
            label={t(key)}
            disabled
          />
        ))}
      </ContextMenu>
    );
  };
}
