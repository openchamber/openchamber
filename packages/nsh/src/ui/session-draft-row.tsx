import { computed, Text, View } from "nsh";

import { sessionDetailedRowPaddingLeft, sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { SessionDraft } from "@/stores/useSessionDraftsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { TimelineProjectIcon, TimelineProjectName } from "./session-timeline-row-body";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type SessionDraftRowProps = {
  draft: SessionDraft;
  depth: number;
  detailed: boolean;
  mixed: boolean;
  alwaysShowActions: boolean;
  mobileVariant: boolean;
  setSessionSwitcherOpen: (open: boolean) => void;
  selected?: boolean;
  onOpen?: () => void;
  onDiscard?: () => void;
  branch?: string | null;
  testID?: string;
};

const pixels = (length: string): number =>
  [...length.matchAll(/(-?\d+(?:\.\d+)?)px/g)].reduce((sum, match) => sum + Number(match[1]), 0);

const SELECTED = "bg-oc-selected text-interactive-selection-foreground";

export function SessionDraftRow(props: SessionDraftRowProps) {
  const project = select(useProjectsStore, (state) => (
    props.detailed && props.mixed && props.draft.projectId
      ? state.projects.find((entry) => entry.id === props.draft.projectId) ?? null
      : null
  ));
  const projectNamed = select(useProjectsStore, (state) => state.projects.length > 1);
  const firstLine = computed(() => props.draft.text.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "");
  const attachmentCount = () => props.draft.attachments.length;
  const label = () => firstLine() || (attachmentCount() === 1
    ? t("sessions.sidebar.draft.attachmentsSingle", { count: attachmentCount() })
    : t("sessions.sidebar.draft.attachmentsPlural", { count: attachmentCount() }));
  const branch = () => (props.detailed ? props.branch ?? null : null);
  const detailed = () => props.detailed && Boolean(project() || branch() || (firstLine() && attachmentCount() > 0));
  const selected = () => props.selected === true;
  const attachment = () => Boolean(firstLine()) && attachmentCount() > 0;

  const projectMarks = () => {
    const shown = project();
    if (!shown) return null;
    return (
      <>
        <TimelineProjectIcon project={shown} label={projectNamed() ? null : (shown.label?.trim() || shown.path || "").trim()} />
        {projectNamed() ? <TimelineProjectName project={shown} separated={false} /> : null}
      </>
    );
  };

  const open = () => {
    if (props.mobileVariant) props.setSessionSwitcherOpen(false);
    props.onOpen?.();
  };

  return (
    <View
      testID={props.testID}
      style={{ paddingStart: pixels(detailed() ? sessionDetailedRowPaddingLeft(props.depth) : sessionTreeRowPaddingLeft(props.depth)) }}
      focusable={false}
      onPress={open}
      class={cx(
        "group relative my-0.5 cursor-pointer flex-row rounded-md pe-2.5",
        detailed() ? "py-1.5" : "py-[5px]",
        detailed() ? "flex-col gap-px" : "items-center gap-1.5",
        selected() ? SELECTED : "hover:bg-interactive-hover/60",
      )}
    >
      <View class={cx("w-full min-w-0 flex-1 flex-row items-center gap-1.5", detailed() && "h-5")}>
        {detailed() ? null : (
          <View class="size-3.5 shrink-0 items-center justify-center text-muted-foreground">
            <Icon name="edit" class="size-3" />
          </View>
        )}
        <View
          testID={props.testID ? `${props.testID}-open` : undefined}
          role="button"
          focusable
          accessibilityLabel={t("sessions.sidebar.draft.openAria", { label: label() })}
          onPress={open}
          class="relative min-w-0 flex-1 flex-row items-center gap-1"
        >
          <Text
            class={cx(
              "min-w-0 flex-1 truncate text-start text-[13.5px] leading-[20px] italic",
              selected() ? "text-interactive-selection-foreground" : "text-oc-title-rest",
            )}
          >
            {label()}
          </Text>
          <View
            class={cx(
              "ms-auto shrink-0 flex-row items-center gap-1",
              props.alwaysShowActions ? "pe-7" : "group-hover:opacity-0 group-has-focus-visible:opacity-0",
            )}
          >
            {!detailed() && attachment() ? <Icon name="attachment-2" class="size-3 text-muted-foreground" /> : null}
          </View>
        </View>
      </View>
      {detailed() ? (
        <View class="h-4 w-full min-w-0 flex-row items-center gap-1">
          {projectMarks()}
          <Icon name="edit" class="size-3 shrink-0 text-muted-foreground" />
          {branch() ? (
            <Text class="min-w-0 truncate text-[12px] leading-[17px] text-muted-foreground" style={{ direction: "ltr" }}>
              {branch()}
            </Text>
          ) : null}
          {attachment() ? <Icon name="attachment-2" class="ms-auto size-3 shrink-0 text-muted-foreground" /> : null}
        </View>
      ) : null}
      <View
        class={cx(
          "absolute end-1 z-10 flex-row items-center",
          detailed() ? "top-1.5 h-5" : "top-0 bottom-0",
          props.alwaysShowActions ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100",
        )}
      >
        <Tooltip side="top" sideOffset={6} content={t("sessions.sidebar.draft.discard")}>
          <TooltipPressable
            testID={props.testID ? `${props.testID}-discard` : undefined}
            role="button"
            focusable
            accessibilityLabel={t("sessions.sidebar.draft.discard")}
            onPress={() => props.onDiscard?.()}
            class={cx(
              "items-center justify-center rounded-md text-muted-foreground hover:text-foreground",
              props.alwaysShowActions ? "size-6" : "size-4",
            )}
          >
            <Icon name="close" class={props.alwaysShowActions ? "size-3.5" : "size-3"} />
          </TooltipPressable>
        </Tooltip>
      </View>
    </View>
  );
}
