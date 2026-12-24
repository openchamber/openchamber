import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { AutomationView, OpencodeToolResult, ScheduleView } from "@/components/chat/message/parts/opencodeToolResult";

import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleString } from "../lib/i18n/intl";
import { Icon } from "./icon";
import { Actions, Field, List, ListRow, RawToggleContext, Section, WebLinkRow } from "./tool-result-parts";
import { TOOL_SURFACE_META_TEXT } from "./tool-row-text";

type ResultOf<Tool extends OpencodeToolResult["tool"]> = Extract<OpencodeToolResult, { tool: Tool }>["data"];

type FormattedDateTimes = { nextDueAt?: string; end?: string };
type RowScope = { testID?: string };

const META_TEXT = `${TOOL_SURFACE_META_TEXT} whitespace-pre-wrap break-words text-foreground`;
const CODE_TEXT = "font-mono text-[12px] leading-[18px]";

const rowID = (scope: RowScope, index: number) => scope.testID ? `${scope.testID}-row-${index}` : undefined;
const contentID = (scope: RowScope, index: number) => scope.testID ? `${scope.testID}-content-${index}` : undefined;

function defaultDateTime(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? dateToLocaleString(date, currentIntlLocale(), { dateStyle: "medium", timeStyle: "short" })
    : "";
}

const folderName = (directory: string): string => directory.split(/[\\/]/).filter(Boolean).pop() ?? directory;

function FolderRow(props: { directory: string; secondary?: string }) {
  return (
    <ListRow
      icon={<Icon name="folder-6" class="size-3.5 shrink-0 text-muted-foreground" />}
      primary={folderName(props.directory)}
      secondary={props.secondary ?? props.directory}
      title={props.directory}
    />
  );
}

function WorktreeBody(props: { data: { directory: string } } & RowScope) {
  return (
    <>
      <View testID={rowID(props, 0)}>
        <FolderRow directory={props.data.directory} />
      </View>
      <Actions />
    </>
  );
}

function WorktreesBody(props: { data: ResultOf<"worktree_list"> } & RowScope) {
  return (
    <>
      <List count={props.data.worktrees.length}>
        {props.data.worktrees.map((worktree, index) => (
          <View testID={rowID(props, index)}>
            <FolderRow
              directory={worktree.directory}
              secondary={worktree.type === "root" ? t("chat.toolPart.opencode.worktree.root") : undefined}
            />
          </View>
        ))}
      </List>
      <Actions />
    </>
  );
}

function ModelsBody(props: { data: ResultOf<"models"> } & RowScope) {
  const models = () =>
    props.data.providers.flatMap((provider) => provider.models.map((model) => ({ ...model, provider: provider.name ?? provider.id })));
  const more = () => {
    const { total, next } = props.data;
    return total === undefined || next === undefined ? undefined : next === null ? 0 : total - next;
  };
  return (
    <>
      <List count={models().length} more={more()}>
        {models().map((model, index) => (
          <View testID={rowID(props, index)}>
            <ListRow primary={model.name ?? model.id} secondary={model.provider} title={model.id} />
          </View>
        ))}
      </List>
      <Actions />
    </>
  );
}

function McpCatalogBody(props: { data: ResultOf<"list_mcp_resources"> } & RowScope) {
  const resources = () => props.data.resources;
  const templates = () => props.data.templates;
  return (
    <>
      {resources().length + templates().length === 0 ? <List count={0}>{null}</List> : null}
      {resources().length > 0 ? (
        <Section label={t("chat.toolPart.opencode.mcp.resources")}>
          <List count={resources().length}>
            {resources().map((resource, index) => (
              <View testID={rowID(props, index)}>
                <ListRow primary={resource.name} secondary={resource.server} title={resource.description ?? resource.uri} />
              </View>
            ))}
          </List>
        </Section>
      ) : null}
      {templates().length > 0 ? (
        <Section label={t("chat.toolPart.opencode.mcp.templates")}>
          <List count={templates().length}>
            {templates().map((template, index) => (
              <View testID={rowID(props, resources().length + index)}>
                <ListRow primary={template.name} secondary={template.server} title={template.description ?? template.uriTemplate} />
              </View>
            ))}
          </List>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

function McpContentBody(props: { data: ResultOf<"read_mcp_resource"> } & RowScope) {
  return (
    <>
      <View testID={rowID(props, 0)}>
        <ListRow primary={props.data.uri} secondary={props.data.server} title={props.data.uri} />
      </View>
      {props.data.contents.map((content, index) =>
        content.type === "text" ? (
          <Text testID={contentID(props, index)} class={META_TEXT}>{content.text}</Text>
        ) : (
          <Text testID={contentID(props, index)} class={`${TOOL_SURFACE_META_TEXT} text-muted-foreground`}>
            {t("chat.toolPart.opencode.mcp.binary", { type: content.mimeType ?? "application/octet-stream" })}
          </Text>
        ),
      )}
      <Actions />
    </>
  );
}

const describeWhen = (schedule: ScheduleView): string => {
  const { when } = schedule;
  const phrase =
    when.type === "in"
      ? t("chat.toolPart.opencode.schedule.in", { value: when.in })
      : when.type === "at"
        ? t("chat.toolPart.opencode.schedule.at", { value: when.at.replace("T", " ") })
        : when.type === "every"
          ? t("chat.toolPart.opencode.schedule.every", { value: when.every })
          : t("chat.toolPart.opencode.schedule.cron", { value: when.cron });
  return schedule.tz ? `${phrase} (${schedule.tz})` : phrase;
};

function ConditionText(props: { condition: NonNullable<ScheduleView["if"]> }) {
  return props.condition.type === "shell" ? (
    <Text class={`${CODE_TEXT} break-all`}>{props.condition.run}</Text>
  ) : (
    <Text>{t("chat.toolPart.opencode.schedule.codeCheck")}</Text>
  );
}

function conditionField(label: string, condition: ScheduleView["if"]) {
  return condition ? <Field label={label}><ConditionText condition={condition} /></Field> : null;
}

function ScheduleBody(props: { schedule: ScheduleView; formattedDateTimes?: FormattedDateTimes }) {
  const schedule = () => props.schedule;
  const next = () => schedule().nextDueAt ? props.formattedDateTimes?.nextDueAt ?? defaultDateTime(schedule().nextDueAt) : "";
  const ends = () => schedule().endsAt ? props.formattedDateTimes?.end ?? defaultDateTime(schedule().endsAt) : "";
  const gated = () => Boolean(schedule().if ?? schedule().until);
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.when")}>
        <Text>{describeWhen(schedule())}</Text>
      </Field>
      {conditionField(t("chat.toolPart.opencode.field.if"), schedule().if)}
      {conditionField(t("chat.toolPart.opencode.field.until"), schedule().until)}
      {next() && schedule().status === "active" ? (
        <Field label={t(gated() ? "chat.toolPart.opencode.field.nextCheck" : "chat.toolPart.opencode.field.nextRun")}>
          <Text>{next()}</Text>
        </Field>
      ) : null}
      {ends() ? (
        <Field label={t("chat.toolPart.opencode.field.ends")}>
          <Text>{ends()}</Text>
        </Field>
      ) : null}
      {schedule().remainingRuns !== undefined ? (
        <Field label={t("chat.toolPart.opencode.field.runsLeft")}>
          <Text>{String(schedule().remainingRuns)}</Text>
        </Field>
      ) : null}
      {schedule().status !== "active" ? (
        <Field label={t("chat.toolPart.openchamber.field.state")}>
          <Text>{schedule().status === "paused" ? t("chat.toolPart.openchamber.schedule.paused") : t("chat.toolPart.opencode.schedule.done")}</Text>
        </Field>
      ) : null}
      <Text class={META_TEXT}>{schedule().prompt}</Text>
      <Actions />
    </>
  );
}

function SchedulesBody(props: { data: ResultOf<"schedule_list"> } & RowScope) {
  return (
    <>
      <List count={props.data.schedules.length}>
        {props.data.schedules.map((schedule, index) => (
          <View testID={rowID(props, index)}>
            <ListRow
              primary={schedule.name ?? schedule.prompt.split("\n")[0]}
              secondary={[
                describeWhen(schedule),
                schedule.until ? t("chat.toolPart.opencode.schedule.untilCheck") : schedule.if ? t("chat.toolPart.opencode.schedule.ifCheck") : undefined,
                schedule.status === "paused"
                  ? t("chat.toolPart.openchamber.schedule.paused")
                  : schedule.status === "done"
                    ? t("chat.toolPart.opencode.schedule.done")
                    : undefined,
              ].filter(Boolean).join(" · ")}
              title={schedule.prompt}
            />
          </View>
        ))}
      </List>
      <Actions />
    </>
  );
}

const describeTrigger = (automation: AutomationView): string => {
  const { trigger } = automation;
  if (trigger.type === "event") return t("chat.toolPart.opencode.automation.event", { value: `${trigger.server} ${trigger.event}` });
  const phrase =
    trigger.type === "at"
      ? t("chat.toolPart.opencode.schedule.at", { value: trigger.at.replace("T", " ") })
      : trigger.type === "every"
        ? t("chat.toolPart.opencode.schedule.every", { value: trigger.every })
        : t("chat.toolPart.opencode.schedule.cron", { value: trigger.cron });
  return automation.tz ? `${phrase} (${automation.tz})` : phrase;
};

const automationSummary = ({ action }: AutomationView): string =>
  action.type === "prompt" ? action.prompt : action.type === "code" ? action.code : action.command;

function AutomationBody(props: { automation: AutomationView; formattedDateTimes?: FormattedDateTimes }) {
  const automation = () => props.automation;
  const action = () => automation().action;
  const next = () => automation().nextDueAt ? props.formattedDateTimes?.nextDueAt ?? defaultDateTime(automation().nextDueAt) : "";
  const ends = () => automation().expires ? props.formattedDateTimes?.end ?? defaultDateTime(automation().expires) : "";
  const sendsTo = (): JSX.Element | null => {
    const current = action();
    if (current.type !== "prompt" || !(current.to?.subagent || current.to?.session)) return null;
    return (
      <Field label={t("chat.toolPart.opencode.field.sendsTo")}>
        {current.to.subagent ? (
          <Text>{t("chat.toolPart.opencode.automation.subagent", { value: current.to.subagent })}</Text>
        ) : (
          <Text class={`${CODE_TEXT} break-all`}>{current.to.session}</Text>
        )}
      </Field>
    );
  };
  const body = (): JSX.Element => {
    const current = action();
    if (current.type === "prompt") return <Text class={META_TEXT}>{current.prompt}</Text>;
    return (
      <Section label={t(current.type === "code" ? "chat.toolPart.opencode.automation.code" : "chat.toolPart.opencode.automation.shell")}>
        <Text class={`${CODE_TEXT} whitespace-pre-wrap break-words text-foreground`}>{current.type === "code" ? current.code : current.command}</Text>
      </Section>
    );
  };
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.when")}>
        <Text>{describeTrigger(automation())}</Text>
      </Field>
      {next() && automation().status === "active" ? (
        <Field label={t("chat.toolPart.opencode.field.nextRun")}>
          <Text>{next()}</Text>
        </Field>
      ) : null}
      {ends() ? (
        <Field label={t("chat.toolPart.opencode.field.ends")}>
          <Text>{ends()}</Text>
        </Field>
      ) : null}
      {automation().status !== "active" ? (
        <Field label={t("chat.toolPart.openchamber.field.state")}>
          <Text>{automation().status === "paused" ? t("chat.toolPart.openchamber.schedule.paused") : t("chat.toolPart.opencode.schedule.done")}</Text>
        </Field>
      ) : null}
      {sendsTo()}
      {body()}
      <Actions />
    </>
  );
}

function AutomationsBody(props: { data: ResultOf<"automation_list"> } & RowScope) {
  return (
    <>
      <List count={props.data.automations.length}>
        {props.data.automations.map((automation, index) => (
          <View testID={rowID(props, index)}>
            <ListRow
              primary={automation.name ?? automationSummary(automation).split("\n")[0]}
              secondary={[
                describeTrigger(automation),
                automation.action.type === "code"
                  ? t("chat.toolPart.opencode.automation.code")
                  : automation.action.type === "shell"
                    ? t("chat.toolPart.opencode.automation.shell")
                    : undefined,
                automation.status === "paused"
                  ? t("chat.toolPart.openchamber.schedule.paused")
                  : automation.status === "done"
                    ? t("chat.toolPart.opencode.schedule.done")
                    : undefined,
              ].filter(Boolean).join(" · ")}
              title={automationSummary(automation)}
            />
          </View>
        ))}
      </List>
      <Actions />
    </>
  );
}

function ArtifactBody(props: { data: ResultOf<"artifact_create"> }) {
  return (
    <>
      <WebLinkRow url={props.data.url} icon="global" primary={props.data.title} secondary={props.data.provider} />
      <Actions />
    </>
  );
}

function ArtifactContentBody(props: { data: ResultOf<"artifact_read"> } & RowScope) {
  const paths = () => Object.keys(props.data.files);
  return (
    <>
      <WebLinkRow url={props.data.info.url} icon="global" primary={props.data.info.title} secondary={props.data.info.provider} />
      <Section label={t("chat.toolPart.opencode.artifact.files")}>
        <List count={paths().length}>
          {paths().map((path, index) => (
            <View testID={rowID(props, index)}>
              <ListRow icon={<Icon name="file-text" class="size-3.5 shrink-0 text-muted-foreground" />} primary={path} />
            </View>
          ))}
        </List>
      </Section>
      <Actions />
    </>
  );
}

function renderOpencodeView(result: OpencodeToolResult, props: OpencodeToolOutputProps): JSX.Element {
  switch (result.tool) {
    case "session_rename":
      return (
        <>
          <Field label={t("chat.toolPart.opencode.field.title")}>
            <Text>{result.data.title}</Text>
          </Field>
          <Actions />
        </>
      );
    case "session_move":
      return (
        <>
          <Field label={t("chat.toolPart.openchamber.field.folder")}>
            <Text>{result.data.directory}</Text>
          </Field>
          <Actions />
        </>
      );
    case "worktree_create":
    case "worktree_remove":
      return <WorktreeBody data={result.data} testID={props.testID} />;
    case "worktree_list":
      return <WorktreesBody data={result.data} testID={props.testID} />;
    case "models":
      return <ModelsBody data={result.data} testID={props.testID} />;
    case "list_mcp_resources":
      return <McpCatalogBody data={result.data} testID={props.testID} />;
    case "read_mcp_resource":
      return <McpContentBody data={result.data} testID={props.testID} />;
    case "schedule_create":
    case "schedule_pause":
    case "schedule_resume":
      return <ScheduleBody schedule={result.data} formattedDateTimes={props.formattedDateTimes} />;
    case "schedule_list":
      return <SchedulesBody data={result.data} testID={props.testID} />;
    case "automation_create":
    case "automation_pause":
    case "automation_resume":
      return <AutomationBody automation={result.data} formattedDateTimes={props.formattedDateTimes} />;
    case "automation_list":
      return <AutomationsBody data={result.data} testID={props.testID} />;
    case "artifact_create":
    case "artifact_update":
      return <ArtifactBody data={result.data} />;
    case "artifact_read":
      return <ArtifactContentBody data={result.data} testID={props.testID} />;
    case "schedule_delete":
    case "automation_delete":
    case "artifact_delete":
      return <Actions />;
  }
}

export type OpencodeToolOutputProps = {
  result: OpencodeToolResult;
  rawToggle: JSX.Element;
  formattedDateTimes?: FormattedDateTimes;
  class?: string;
  testID?: string;
};

export function OpencodeToolOutput(props: OpencodeToolOutputProps) {
  return (
    <RawToggleContext.Provider value={props.rawToggle}>
      <View testID={props.testID} class={props.class}>
        {() => renderOpencodeView(props.result, props)}
      </View>
    </RawToggleContext.Provider>
  );
}
