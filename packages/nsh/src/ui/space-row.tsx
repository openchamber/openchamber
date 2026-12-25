import { Text, View } from "nsh";

import { SPACE_ACTION_TEXT } from "@/components/session/spaces/spaceActionText";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import type { SpaceAction } from "@/lib/spaces/spaces-store";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu } from "./context-menu";
import { Icon } from "./icon";
import { SpaceActionsMenu, SpaceMenuItems } from "./space-actions";
import { SpaceStatusLines } from "./space-status";
import type { SpaceStatusLinesProps } from "./space-status";
import { contextSessionMenuSlots } from "./session-menu-slots";

const SPACE_STATE_TEXT = {
  preparing: "spaces.row.state.preparing",
  running: "spaces.row.state.running",
  exited: "spaces.row.state.stopped",
  failed: "spaces.row.state.failed",
  missing: "spaces.row.state.missing",
  unreachable: "spaces.row.state.unreachable",
} as const satisfies Record<SpaceEntry["state"], string>;

const ACTION_BUTTON_CLASS = "h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-interactive-hover/50 focus-visible:ring-2 focus-visible:ring-ring";


const BADGE_CLASS = "shrink-0 rounded px-1 pb-px text-[12px] leading-none";

export type SpaceActionsState = {
  readonly actions: readonly SpaceAction[];
  readonly applicable: boolean;
  readonly busy: boolean;
  unavailable: (action: SpaceAction) => boolean;
};

export type SpaceRowProps = {
  entry: SpaceEntry;
  actions: "menu" | "sheet";
  showFolder?: boolean;
  diskSize?: string | null;
  spaceActions?: SpaceActionsState;
  spaceStatus?: Omit<SpaceStatusLinesProps, "spaceId" | "className" | "hideStopped">;
  openSpaceApply?: (spaceId: string) => void;
  openSpaceAccess?: (spaceId: string) => void;
  pickSpaceAction?: (spaceId: string, action: SpaceAction) => void;
  openActionsSheet?: (spaceId: string) => void;
  formatPathForDisplay?: (path: string) => string;
  testID?: string;
};

const NO_ACTIONS: SpaceActionsState = { actions: [], applicable: false, busy: false, unavailable: () => false };

function NetworkBadge(props: { network: SpaceEntry["network"]; testID?: string }) {
  return () => {
    const network = props.network;
    if (network === null) {
      return <Text testID={props.testID} class={cx(BADGE_CLASS, "bg-surface-subtle text-muted-foreground")}>{t("spaces.row.network.unknown")}</Text>;
    }
    if (network.mode === "open") {
      return <Text testID={props.testID} class={cx(BADGE_CLASS, "bg-status-warning/10 text-status-warning")}>{t("spaces.create.network.open")}</Text>;
    }
    return <Text testID={props.testID} class={cx(BADGE_CLASS, "bg-status-success/10 text-status-success")}>{t("spaces.row.network.allowlist")}</Text>;
  };
}

function FolderLine(props: { folder: SpaceEntry["projectFolder"]; format: (path: string) => string; testID?: string }) {
  return () => {
    const { folder } = props;
    if (folder.path === null) return null;
    return [
      <Text testID={props.testID} class="break-all text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.format(folder.path)}</Text>,
      folder.found === false ? <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">{t("spaces.row.folderNotFound")}</Text> : null,
    ];
  };
}

export function SpaceRow(props: SpaceRowProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const state = () => props.spaceActions ?? NO_ACTIONS;

  const row = () => {
    const entry = props.entry;
    const { actions: available, applicable, busy, unavailable } = state();
    const toggle = available.find((action) => action === "start" || action === "stop") ?? null;
    const meta = [t(SPACE_STATE_TEXT[entry.state]), ...(props.diskSize ? [props.diskSize] : [])].join(" · ");
    return (
      <View testID={props.actions === "menu" ? undefined : props.testID} class="w-full flex-row items-start gap-2 py-1.5">
        <Icon name="instance" class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <View class="min-w-0 flex-1 gap-0.5">
          <View class="min-w-0 flex-row flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <Text testID={id("name")} class="min-w-0 max-w-full truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{entry.name}</Text>
            <Text testID={id("meta")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{meta}</Text>
            <NetworkBadge testID={id("network")} network={entry.network} />
          </View>
          {props.showFolder ? <FolderLine testID={id("folder")} folder={entry.projectFolder} format={props.formatPathForDisplay ?? ((path) => path)} /> : null}
          <SpaceStatusLines {...props.spaceStatus} spaceId={entry.id} className="pt-1" hideStopped />
        </View>
        <View class="shrink-0 flex-row items-center gap-1">
          {props.actions === "menu" ? [
            applicable ? (
              <Button
                testID={id("apply")}
                variant="outline"
                size="xs"
                disabled={busy}
                label={t("spaces.actions.apply")}
                onPress={() => props.openSpaceApply?.(entry.id)}
              />
            ) : null,
            toggle ? (
              <Button
                testID={id("toggle")}
                variant="outline"
                size="xs"
                disabled={busy || unavailable(toggle)}
                label={t(SPACE_ACTION_TEXT[toggle])}
                onPress={() => props.pickSpaceAction?.(entry.id, toggle)}
              />
            ) : null,
            <SpaceActionsMenu spaceId={entry.id} label={entry.name} className={ACTION_BUTTON_CLASS} omit={["apply", "start", "stop"]}
              menu={state()} onApply={props.openSpaceApply} onAccess={props.openSpaceAccess} onPick={props.pickSpaceAction} />,
          ] : (
            <View
              testID={id("sheet")}
              role="button"
              class={ACTION_BUTTON_CLASS}
              accessibilityLabel={t("spaces.actions.menuAria", { label: entry.name })}
              onPress={() => props.openActionsSheet?.(entry.id)}
            >
              <Icon name="more-2" class="h-4 w-4" />
            </View>
          )}
        </View>
      </View>
    );
  };

  return () => {
    if (props.actions !== "menu") return row();
    return (
      <ContextMenu triggerTestID={props.testID} popupClass="min-w-[200px]" trigger={row()}>
        <SpaceMenuItems spaceId={props.entry.id} slots={contextSessionMenuSlots}
          menu={state()} onApply={props.openSpaceApply} onAccess={props.openSpaceAccess} onPick={props.pickSpaceAction} />
      </ContextMenu>
    );
  };
}
