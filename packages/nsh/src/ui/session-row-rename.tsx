import { cleanup, Overlay, signal, Text, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { sessionDetailedRowPaddingLeft, sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { SidebarRefLink } from "@/components/session/sidebar/sessions/SidebarRefLinks";
import type { RowPlace } from "@/components/session/sidebar/types";
import type { ProjectEntry } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { SelectedRowFill } from "./builtin-selected-fill";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ListedSessionRow } from "./listed-session-row";
import { icons, type IconName } from "./icons";
import { Input, InputEscapeAction } from "./input/input";
import { rowPlaceMark } from "./row-place-mark";
import { rowTooltip } from "./row-tooltip";
import { SessionTimelineRowBody } from "./session-timeline-row-body";
import { StateIcon } from "./state-icon";

export type SessionRefLine = SidebarRefLink;

export type SessionRowRenameProps = {
  sessionRowKey: string;
  depth: number;
  isTwoLineRow: boolean;
  isOneLineTimelineRow: boolean;
  isActive: boolean;
  repeat: boolean;
  timelineProject: ProjectEntry | null;
  tooltipProjectLabel: string | null;
  tooltipBranchLabel: string | null;
  branchPlace: RowPlace | null;
  machineName: string | null;
  primaryRef: SessionRefLine | null;
  moreRefCount: number;
  goal: JSX.Element;
  draft: string;
  setDraft: (value: string) => void;
  onSave: (titleOverride?: string) => void;
  onCancel: () => void;
  formRef?: { current: ViewRef | null };
  inputRef?: { current: ViewRef | null };
  testID?: string;
};

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const px = (value: string) => {
  const parts = value.match(/-?\d+(\.\d+)?px/g) ?? [];
  return parts.reduce((sum, part) => sum + Number.parseFloat(part), 0);
};

const openRenames = signal(0);
export const renamingSession = () => openRenames() > 0;

export function SessionRowRename(props: SessionRowRenameProps) {
  openRenames.update((count) => count + 1);
  cleanup(() => openRenames.update((count) => count - 1));
  const selectedFill = SelectedRowFill();
  const rowMargin = ListedSessionRow() ? "my-px" : "my-0.5";
  let form: ViewRef | null = null;
  const pressedOutside = ({ pagePosition }: { pagePosition: Point }) => {
    void form?.measure().catch(() => null).then((box) => {
      if (!form || !box) return;
      const { x, y } = box.pagePosition;
      const { width, height } = box.bounds.size;
      const inside = pagePosition.x >= x && pagePosition.x <= x + width && pagePosition.y >= y && pagePosition.y <= y + height;
      if (!inside) props.onSave(props.draft);
    });
  };
  const renameForm = (
    <View
      testID={sub(props.testID, "form")}
      ref={(node) => {
        form = node ?? null;
        if (props.formRef) props.formRef.current = node ?? null;
      }}
      class="h-[20px] w-full flex-row items-center gap-2 text-[13.5px] leading-[20px]"
    >
      <InputEscapeAction.Provider value={() => props.onCancel()}>
        <Input
          testID={sub(props.testID, "input")}
          bare
          value={props.draft}
          onChange={(value) => props.setDraft(value)}
          onSubmit={(value) => props.onSave(value)}
          autoFocus
          selectOnOpen
          placeholder={t("sessions.sidebar.session.menu.rename")}
          label={t("sessions.sidebar.session.menu.rename")}
          class="h-[20px] min-w-0 flex-1 px-0"
          inputClass="text-[13.5px]"
        />
      </InputEscapeAction.Provider>
      <View
        testID={sub(props.testID, "save")}
        role="button"
        focusable
        accessibilityLabel={t("sessions.sidebar.session.rename.save")}
        tooltip={rowTooltip(t("sessions.sidebar.session.rename.save"))}
        onPress={() => props.onSave(props.draft)}
        class="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <Icon name="check" class="size-3.5" />
      </View>
      <View
        testID={sub(props.testID, "cancel")}
        role="button"
        focusable
        accessibilityLabel={t("sessions.sidebar.session.rename.cancel")}
        tooltip={rowTooltip(t("sessions.sidebar.session.rename.cancel"))}
        onPress={() => props.onCancel()}
        class="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <Icon name="close" class="size-3.5" />
      </View>
      <Overlay class="pointer-events-none size-0" onPressOutside={pressedOutside} />
    </View>
  );

  const placeLabels = () => ({
    space: t("sessions.sidebar.group.space"),
    machine: props.machineName ? t("sessions.sidebar.group.machineNamed", { machine: props.machineName }) : t("sessions.sidebar.group.machine"),
  });

  const prBadge = () => {
    const ref = props.primaryRef;
    if (!ref) return null;
    return (
      <View testID={sub(props.testID, "ref")} class="shrink-0 flex-row items-center gap-1 text-[12px] leading-[17px] text-muted-foreground">
        {isIconName(ref.icon) ? (
          <StateIcon name={ref.icon} color={ref.color} class="size-3" />
        ) : null}
        {props.isOneLineTimelineRow ? null : (
          <>
            <Text class="leading-none">{ref.label}</Text>
            {props.moreRefCount > 0 ? <Text class="leading-none text-muted-foreground">{`+${props.moreRefCount}`}</Text> : null}
          </>
        )}
      </View>
    );
  };

  return props.isTwoLineRow ? (
    <View
      testID={props.testID}
      style={{ paddingStart: px(sessionDetailedRowPaddingLeft(props.depth)) }}
      class={cx(
        `group relative ${rowMargin} flex-row items-center rounded-md pe-2.5 py-1.5`,
        props.isActive && !props.repeat && `${selectedFill()} text-interactive-selection-foreground`,
      )}
    >
      <SessionTimelineRowBody
        compact={props.isOneLineTimelineRow}
        project={props.timelineProject}
        projectLabel={props.tooltipProjectLabel}
        title={renameForm}
        titleClassName="text-foreground"
        branchLabel={props.tooltipBranchLabel}
        placeMark={rowPlaceMark(props.branchPlace, placeLabels())}
        statusDot={null}
        pinnedMarker={null}
        timeSlot={null}
        directoryIndicator={null}
        prBadge={prBadge()}
        zombieIndicator={null}
        goal={props.goal}
        badges={null}
        hideMetaOnHoverClass=""
      />
    </View>
  ) : (
    <View
      testID={props.testID}
      style={{ paddingStart: px(sessionTreeRowPaddingLeft(props.depth)) }}
      class={`group relative ${rowMargin} flex-row items-center gap-1.5 rounded-md py-[5px] pe-2.5`}
    >
      <View accessibilityElementsHidden class="h-3.5 w-3.5 shrink-0" />
      <View class="min-w-0 flex-1 flex-col gap-0">{renameForm}</View>
    </View>
  );
}
