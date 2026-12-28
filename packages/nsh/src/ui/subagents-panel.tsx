import { signal, Text, View } from "nsh";

import { formatCost } from "@/components/chat/work-status/subagentCost";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { chatColumnPadding } from "./chat-column-padding";
import { cx } from "./class-names";
import { FormCard } from "./form-card";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { PermissionCard } from "./permission-card";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SubagentStatusRow } from "./subagent-status-row";
import type { SubagentRowLook, SubagentStatusRowProps } from "./subagent-status-row";

export type SubagentPanelDetails = {
  task?: string | null;
  forms?: readonly FormRequest[];
  permissions?: readonly PermissionRequest[];
  formPropsFor?: (form: FormRequest) => Omit<Parameters<typeof FormCard>[0], "form" | "directory" | "testID">;
  permissionPropsFor?: (permission: PermissionRequest) => Omit<Parameters<typeof PermissionCard>[0], "permission" | "testID">;
};

export type SubagentsPanelProps = {
  directory: string | null;
  rows?: readonly SubagentRow[];
  detailsBySession?: ReadonlyMap<string, SubagentPanelDetails>;
  openChildSession?: (id: string, label: string, directory?: string) => void;
  rowPresentation?: {
    subagentRowLook?: (row: SubagentRow) => SubagentRowLook;
    subagentElapsedMs?: (child: SubagentRow["child"]) => number;
    activityStartedAt?: (child: SubagentRow["child"]) => SubagentStatusRowProps["activityStartedAt"];
    sessionReadDirectory?: (child: SubagentRow["child"]) => SubagentStatusRowProps["sessionReadDirectory"];
    formattedTelemetryTokens?: (child: SubagentRow["child"]) => SubagentStatusRowProps["formattedTelemetryTokens"];
  };
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px]";
const META = "text-[12.5px] leading-[18px]";

function Details(props: {
  row: SubagentRow;
  directory: string | null;
  details?: SubagentPanelDetails;
  openSession?: () => void;
  testID?: string;
}) {
  const taskOpen = signal(false);
  const requestsWidth = signal(0);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const task = () => props.details?.task;
  const forms = () => props.details?.forms ?? [];
  const permissions = () => props.details?.permissions ?? [];
  const output = () => props.row.run?.output ?? "";

  return (
    <>
      <If when={forms().length > 0 || permissions().length > 0}>
        <View testID={part("requests")} class="mb-1.5 ms-[1.5625rem] gap-2" onLayout={({ bounds }) => requestsWidth.set(bounds.size.width)} style={{ paddingHorizontal: chatColumnPadding(requestsWidth()) }}>
          <Each of={forms()} key={(form) => form.id}>
            {(form) => <FormCard {...props.details?.formPropsFor?.(form())} testID={part(`form-${form().id}`)} form={form()} directory={props.directory ?? undefined} />}
          </Each>
          <Each of={permissions()} key={(permission) => permission.id}>
            {(permission) => <PermissionCard {...props.details?.permissionPropsFor?.(permission())} testID={part(`permission-${permission().id}`)} permission={permission()} />}
          </Each>
        </View>
      </If>
      <View testID={part("details")} class="mb-1.5 ms-[1.5625rem] gap-2.5 rounded-lg bg-oc-tile px-3 py-2.5">
        <View class="gap-1">
          <Text role="header" class={`${MICRO} font-medium text-muted-foreground`}>{t("subagents.panel.report")}</Text>
          {output().trim() ? (
            <View class={props.row.run?.state === "error" ? "text-status-error" : undefined}>
              <SimpleMarkdownRenderer content={output()} singleTilde={false} enableFileReferences={false} />
            </View>
          ) : (
            <Text class={`${META} text-muted-foreground`}>{t("subagents.panel.noReport")}</Text>
          )}
        </View>
        {task() ? (
          <View class="gap-1">
            <View
              testID={part("task-toggle")}
              role="button"
              accessibilityLabel={t("subagents.panel.task")}
              accessibilityState={{ expanded: taskOpen() }}
              class="self-start flex-row items-center gap-1 text-muted-foreground hover:text-foreground"
              onPress={() => taskOpen.set(!taskOpen())}
            >
              <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", taskOpen() && "rotate-90 rtl:-rotate-90")} />
              <Text class={`${MICRO} font-medium`}>{t("subagents.panel.task")}</Text>
            </View>
            {taskOpen() ? (
              <ScrollableOverlay outerClass="max-h-72" fillContainer={false} disableHorizontal>
                <Text testID={part("task")} class={`${MICRO} whitespace-pre-wrap break-words font-mono text-foreground`} style={{ writingDirection: "auto" }}>
                  {task() ?? ""}
                </Text>
              </ScrollableOverlay>
            ) : null}
          </View>
        ) : null}
        {props.openSession ? (
          <View class="items-start">
            <Button testID={part("open")} size="xs" variant="ghost" onPress={props.openSession} accessibilityLabel={t("subagents.panel.openSession")}>
              <Icon name="chat-4" class="size-3.5" />
              <Text>{t("subagents.panel.openSession")}</Text>
            </Button>
          </View>
        ) : null}
      </View>
    </>
  );
}

export function SubagentsPanel(props: SubagentsPanelProps) {
  const toggled = signal<ReadonlySet<string>>(new Set());
  const sessionId = select(useSessionUIStore, (current) => current.currentSessionId);
  const rows = () => props.rows ?? [];
  const finished = () => rows().filter((row) => row.finished).length;
  const cost = () => rows().reduce((total, row) => total + row.cost, 0);
  const toggle = (id: string) => {
    const next = new Set(toggled());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    toggled.set(next);
  };

  const empty = memo(() => !sessionId() || rows().length === 0);

  return () => empty() ? (
    <Text testID={props.testID} class={`${META} px-4 py-6 text-muted-foreground`}>{t("subagents.panel.empty")}</Text>
  ) : (
    <View testID={props.testID} class="h-full min-h-0">
      <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="px-3 py-3" disableHorizontal>
        <Each of={rows()} key={(row) => row.child.id}>
          {(row) => {
            const child = () => row().child;
            const label = () => child().title?.trim() || t("chat.workStatus.subagent.untitled");
            const open = () => (row().blocked || row().asked) !== toggled().has(child().id);
            const id = props.testID ? `${props.testID}-${child().id}` : undefined;
            return (
              <>
                <SubagentStatusRow
                  activityStartedAt={props.rowPresentation?.activityStartedAt?.(child())}
                  sessionReadDirectory={props.rowPresentation?.sessionReadDirectory?.(child())}
                  formattedTelemetryTokens={props.rowPresentation?.formattedTelemetryTokens?.(child())}
                  subagentRowLook={props.rowPresentation?.subagentRowLook?.(row())}
                  subagentElapsedMs={props.rowPresentation?.subagentElapsedMs?.(child())}
                  row={row()} directory={props.directory} testID={id} onClick={() => toggle(child().id)} ariaLabel={label()} expanded={open()} showActivity />
                <If when={open()}>
                  <Details
                    testID={id}
                    row={row()}
                    directory={props.directory}
                    details={props.detailsBySession?.get(child().id)}
                    openSession={props.directory ? () => props.openChildSession?.(child().id, label(), child().directory) : undefined}
                  />
                </If>
              </>
            );
          }}
        </Each>
      </ScrollableOverlay>
      <View testID={props.testID ? `${props.testID}-summary` : undefined} class="shrink-0 flex-row flex-wrap items-center gap-x-1.5 border-t border-oc-edge px-3 py-2 text-muted-foreground">
        <Text class={`${MICRO} tabular-nums`} style={{ writingDirection: "auto" }}>{t("subagents.panel.summary", { done: finished(), total: rows().length })}</Text>
        {cost() > 0 ? (
          <>
            <Text class={MICRO} accessibilityElementsHidden>·</Text>
            <Text class={`${MICRO} tabular-nums`} style={{ writingDirection: "ltr" }}>{formatCost(cost())}</Text>
          </>
        ) : null}
      </View>
    </View>
  );
}
