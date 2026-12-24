import { effect, Text, untracked, View } from "nsh";
import { formatTelemetryTokens } from "@/components/chat/work-status/telemetry";
import { subagentElapsedMs, subagentRowLook } from "@/components/chat/work-status/useSubagentRows";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import { sessionReadDirectory } from "@/sync/session-read-directory";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SubagentStatusRow } from "./subagent-status-row";
import { Tooltip } from "./tooltip";
import { WorkStatusCollapsibleSection } from "./work-status-primitives";
import { t } from "../lib/i18n";

const SECTION_ID = "subagents";

export type WorkStatusSubagentsSectionProps = {
  sessionId: string | null;
  directory: string | null;
  rows?: readonly SubagentRow[];
  openSubagentsPanel?: (directory: string) => void;
  openChildSession?: (childId: string, label: string, childDirectory?: string) => void;
  onPresence?: (id: string, present: boolean) => void;
  testID?: string;
};

const EMPTY_ROWS: readonly SubagentRow[] = [];

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function WorkStatusSubagentsSection(props: WorkStatusSubagentsSectionProps) {
  const rows = () => props.rows ?? EMPTY_ROWS;
  const isMobile = () => useUIStore((state) => state.isMobile);
  let hadChildren = untracked(rows).length > 0;

  effect(() => {
    const present = rows().length > 0;
    if (present && !hadChildren) useUIStore.getState().setWorkStatusSectionExpanded(SECTION_ID, true);
    hadChildren = present;
  });

  effect(() => {
    const present = rows().length > 0;
    const report = props.onPresence;
    untracked(() => report?.("subagents", present));
    return () => untracked(() => report?.("subagents", false));
  });

  return () => {
    const list = rows();
    if (list.length === 0) return null;
    const busyChildren = list.filter((row) => row.busy).length;
    const directory = props.directory;
    const panelAvailable = !isMobile();
    return (
      <WorkStatusCollapsibleSection
        testID={props.testID}
        id={SECTION_ID}
        title={t("chat.workStatus.section.subagents")}
        icon="ai-agent"
        defaultExpanded
        summary={busyChildren > 0 ? `${busyChildren}/${list.length}` : String(list.length)}
        titleAction={
          panelAvailable && directory ? (
            <Tooltip triggerClass="shrink-0 flex-row" side="top" sideOffset={6} content={<Text>{t("chat.workStatus.subagent.openPanel")}</Text>}>
              <Button
                testID={part(props.testID, "open-panel")}
                size="icon"
                variant="ghost"
                class="size-6 shrink-0 text-muted-foreground"
                onPress={() => props.openSubagentsPanel?.(directory)}
                accessibilityLabel={t("chat.workStatus.subagent.openPanel")}
              >
                <Icon name="external-link" class="size-[0.8125rem]" />
              </Button>
            </Tooltip>
          ) : undefined
        }
      >
        <ScrollableOverlay outerClass="max-h-[336px]" disableHorizontal fillContainer={false}>
          {list.map((row) => {
            const label = row.child.title?.trim() || t("chat.workStatus.subagent.untitled");
            return (
              <View testID={part(props.testID, `row-${row.child.id}`)}>
                <SubagentStatusRow
                  row={row}
                  directory={directory}
                  subagentRowLook={subagentRowLook(row)}
                  subagentElapsedMs={subagentElapsedMs(row.child)}
                  sessionReadDirectory={sessionReadDirectory(row.child.id, row.child.directory)}
                  formattedTelemetryTokens={formatTelemetryTokens(row.tokens)}
                  onClick={directory ? () => props.openChildSession?.(row.child.id, label, row.child.directory) : undefined}
                  ariaLabel={t("chat.workStatus.action.openSubagent", { name: label })}
                />
              </View>
            );
          })}
        </ScrollableOverlay>
      </WorkStatusCollapsibleSection>
    );
  };
}
