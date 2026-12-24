import { signal, Text, View } from "nsh";
import type { JSX, TextStyle } from "nsh";
import { z } from "zod";

import { getVisiblePermissionPatterns } from "@/components/chat/permissionCardPatterns";
import { permissionFilePreviewsSchema } from "@/components/chat/permissionFilePreviews";
import type { I18nKey } from "@/lib/i18n";
import type { JsonValue, PermissionReply, PermissionRequest } from "@/lib/opencode/model";
import { toolFileDiffs } from "@/lib/opencode/tools";
import { safetyHoldOf } from "@/lib/permissionSafetyHold";
import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { DiffPreview, WritePreview } from "./chat-diff-preview";
import { cx } from "./class-names";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import { getPermissionToolPresentation, getToolDisplayName } from "./permission-tool-presentation";
import { ScrollableOverlay } from "./scrollable-overlay";

export type PermissionTarget = { value: string; isPath: boolean; file?: string; labelKey?: I18nKey };

export type PermissionSummary = { titleKey: I18nKey; tool?: string; targets: PermissionTarget[]; scope?: string; metadataExplained: boolean };

export type PermissionFilePreview = { file: string; patch: string };

export type PermissionShortcutHints = { permission_allow_once?: string; permission_allow_always?: string; permission_deny?: string };

export type PermissionRequestContentProps = {
  permission: PermissionRequest;
  summary?: PermissionSummary;
  isShellAction?: boolean;
  visiblePatterns?: string[];
  filePreviews?: PermissionFilePreview[];
  sourceCommand?: string;
  displayPath?: (path: string) => string;
  testID?: string;
};

export type PermissionActionsProps = {
  permission: PermissionRequest;
  isResponding: boolean;
  onRespond: (response: PermissionReply) => void;
  variant: "inline" | "dock";
  offline?: boolean;
  canSave?: boolean;
  savePatterns?: string[];
  shortcutHints?: PermissionShortcutHints;
  testID?: string;
};

export type PermissionResponseState = {
  isResponding: boolean;
  hasResponded: boolean;
  respond: (response: PermissionReply) => void;
};

export type PermissionCardProps = {
  permission: PermissionRequest;
  onResponse?: (response: "once" | "always" | "reject") => void;
  permissionResponse?: PermissionResponseState;
  isFromSubagent?: boolean;
  content?: Omit<PermissionRequestContentProps, "permission" | "testID">;
  actions?: Omit<PermissionActionsProps, "permission" | "isResponding" | "onRespond" | "variant" | "testID">;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const CODE_BLOCK = "rounded-[4px] p-2";
const CODE_TEXT: TextStyle = { fontSize: 12.5, lineHeight: 20 };
const TOOL_SURFACE = "rounded-xl border border-edge-muted bg-transparent p-1";

const SAFETY_KIND_LABEL_KEYS = new Map<string, I18nKey>([
  ["read_only", "routing.safetyKind.readOnly"],
  ["writes_project", "routing.safetyKind.writesProject"],
  ["git_history", "routing.safetyKind.gitHistory"],
  ["deletes_data", "routing.safetyKind.deletesData"],
  ["system_change", "routing.safetyKind.systemChange"],
  ["external_side_effect", "routing.safetyKind.externalSideEffect"],
  ["data_exfiltration", "routing.safetyKind.dataExfiltration"],
]);

const safetyKindLabelKey = (kind: string): I18nKey => SAFETY_KIND_LABEL_KEYS.get(kind) ?? "routing.safetyKind.unknown";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const metaText = z.union([z.string(), z.number()]);
const metaNumber = z.number();
const metaHeaders = z.record(z.string(), z.json());

type Metadata = Readonly<Record<string, JsonValue>>;

const getMeta = (metadata: Metadata, key: string, fallback = ""): string => {
  const parsed = metaText.safeParse(metadata[key]);
  return parsed.success ? String(parsed.data) : fallback;
};

const getMetaNum = (metadata: Metadata, key: string): number | undefined => {
  const parsed = metaNumber.safeParse(metadata[key]);
  return parsed.success ? parsed.data : undefined;
};

const getMetaBool = (metadata: Metadata, key: string): boolean => Boolean(metadata[key]);

const firstMeta = (metadata: Metadata, keys: readonly string[]) => keys.map((key) => getMeta(metadata, key)).find(Boolean) ?? "";

const PATH_KEYS = ["path", "file_path", "filename", "filePath", "filepath"] as const;

function BashBlock(props: { code: string; class?: string; testID?: string }) {
  return (
    <ScrollableOverlay
      frameTestID={props.testID}
      outerClass={cx("max-h-48 rounded bg-muted/30", props.class)}
      disableHorizontal
      useScrollShadow
      scrollShadowSize={16}
    >
      <HighlightedCode language="bash" code={props.code} class={cx(CODE_BLOCK, "bg-transparent")} codeStyle={CODE_TEXT} wrap />
    </ScrollableOverlay>
  );
}

function Labelled(props: { label: string; children?: JSX.Element; class?: string }) {
  return (
    <View class={cx("mb-2", props.class)}>
      <Text class={cx(META, "mb-1 text-muted-foreground")}>{props.label}</Text>
      {props.children}
    </View>
  );
}

function MetadataDetails(props: { metadata: Metadata; testID?: string }) {
  const open = signal(false);
  return (
    <View testID={props.testID}>
      <View
        testID={part(props.testID, "toggle")}
        role="button"
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class="flex-row items-center gap-1 text-muted-foreground hover:text-foreground"
      >
        <Icon name="arrow-right-s" class={cx("size-3.5", open() ? "rotate-90 rtl:-rotate-90" : null)} />
        <Text class={META}>{t("chat.permissionCard.showDetails")}</Text>
      </View>
      {open() ? (
        <ScrollableOverlay outerClass="mt-1 max-h-32">
          <Text class={cx(META, "rounded bg-muted/30 px-2 py-1 font-mono")} style={{ writingDirection: "ltr" }}>
            {JSON.stringify(props.metadata, null, 2)}
          </Text>
        </ScrollableOverlay>
      ) : null}
    </View>
  );
}

const DEFAULT_SUMMARY = (action: string): PermissionSummary => ({ titleKey: "chat.permissionCard.summary.tool", tool: action, targets: [], metadataExplained: false });

export function PermissionRequestContent(props: PermissionRequestContentProps) {
  return () => {
    const permission = props.permission;
    const held = safetyHoldOf(permission.message);
    const toolName = permission.action || "unknown";
    const tool = toolName.toLowerCase();
    const isBashTool = props.isShellAction === true;
    const metadata: Metadata = permission.metadata ?? {};
    const displayToolName = getToolDisplayName(toolName);
    const displayPath = props.displayPath ?? ((path: string) => path);
    const bashCommand = isBashTool
      ? firstMeta(metadata, ["command", "cmd", "script"]) || props.sourceCommand || permission.resources.join("\n")
      : "";
    const summary = props.summary ?? DEFAULT_SUMMARY(toolName);
    const filePreviews = props.filePreviews ?? permissionFilePreviewsSchema.parse(metadata.files);
    const hasFilePreviews = (displayToolName === "edit" || displayToolName === "write") && filePreviews.length > 0;
    const targets: PermissionTarget[] = isBashTool
      ? (props.visiblePatterns ?? getVisiblePermissionPatterns([...permission.resources], bashCommand)).map((value) => ({ value, isPath: false }))
      : hasFilePreviews ? [] : summary.targets;
    const showTarget = (target: PermissionTarget) => (target.isPath ? displayPath(target.value) : target.value);

    const toolContent = (): JSX.Element => {
      if (hasFilePreviews) {
        return (
          <ScrollableOverlay frameTestID={part(props.testID, "previews")} outerClass="max-h-[480px]" class={TOOL_SURFACE}>
            {filePreviews.map((file) => <DiffPreview diff={file.patch} filePath={file.file} />)}
          </ScrollableOverlay>
        );
      }
      if (isBashTool) {
        const description = getMeta(metadata, "description");
        const workingDir = firstMeta(metadata, ["cwd", "working_directory", "directory", "path"]);
        const timeout = getMetaNum(metadata, "timeout");
        return (
          <>
            {description ? <Text testID={part(props.testID, "description")} class={cx(META, "mb-2 text-muted-foreground")}>{description}</Text> : null}
            {workingDir ? (
              <View testID={part(props.testID, "working-directory")} class="mb-2 flex-row flex-wrap items-center gap-x-[3.25px]">
                <Text class={cx(META, "font-semibold text-muted-foreground")}>{t("chat.permissionCard.workingDirectory")}</Text>
                <Text class={cx(META, "-my-[0.5px] rounded bg-muted/30 px-1 py-[0.5px] font-mono text-muted-foreground")}>{workingDir}</Text>
              </View>
            ) : null}
            {timeout ? (
              <Text testID={part(props.testID, "timeout")} class={cx(META, "mb-2 text-muted-foreground")}>
                <Text class="font-semibold">{t("chat.permissionCard.timeout")}</Text>
                {` ${timeout}ms`}
              </Text>
            ) : null}
            {bashCommand ? <BashBlock code={bashCommand} testID={part(props.testID, "command")} /> : null}
          </>
        );
      }
      if (["edit", "patch", "multiedit", "str_replace", "str_replace_based_edit_tool"].includes(tool)) {
        const previews = toolFileDiffs(permission.metadata);
        const filePath = previews[0]?.file || firstMeta(metadata, PATH_KEYS);
        const changes = previews[0]?.patch || getMeta(metadata, "changes") || getMeta(metadata, "diff");
        const replaceAll = getMetaBool(metadata, "replace_all") || getMetaBool(metadata, "replaceAll");
        return (
          <>
            {replaceAll ? <Text testID={part(props.testID, "replace-all")} class={cx(META, "mb-2 font-semibold text-muted-foreground")}>{t("chat.permissionCard.replaceAll")}</Text> : null}
            {changes ? (
              <ScrollableOverlay frameTestID={part(props.testID, "diff")} outerClass="max-h-[480px]" class={TOOL_SURFACE}>
                <DiffPreview diff={changes} filePath={filePath} />
              </ScrollableOverlay>
            ) : null}
          </>
        );
      }
      if (["write", "create", "file_write"].includes(tool)) {
        const content = firstMeta(metadata, ["content", "text", "data"]);
        if (!content) return null;
        return (
          <ScrollableOverlay frameTestID={part(props.testID, "write")} outerClass="max-h-[480px]" class={TOOL_SURFACE}>
            <WritePreview content={content} filePath={firstMeta(metadata, PATH_KEYS)} />
          </ScrollableOverlay>
        );
      }
      if (["webfetch", "fetch", "curl", "wget"].includes(tool)) {
        const url = firstMeta(metadata, ["url", "uri", "endpoint"]);
        const method = getMeta(metadata, "method") || "GET";
        const headers = metaHeaders.safeParse(metadata.headers);
        const body = firstMeta(metadata, ["body", "data", "payload"]);
        const timeout = getMetaNum(metadata, "timeout");
        const format = getMeta(metadata, "format") || getMeta(metadata, "responseType");
        return (
          <>
            {url ? (
              <Labelled label={t("chat.permissionCard.request")}>
                <View testID={part(props.testID, "request")} class="flex-row items-center gap-2">
                  <Text class={cx(META, "rounded bg-primary/20 px-1.5 py-0.5 font-semibold text-primary")}>{method}</Text>
                  <Text class={cx(META, "flex-1 rounded bg-muted/30 px-2 py-1 font-mono")}>{url}</Text>
                </View>
              </Labelled>
            ) : null}
            {headers.success && Object.keys(headers.data).length > 0 ? (
              <Labelled label={t("chat.permissionCard.headers")}>
                <ScrollableOverlay outerClass="max-h-24">
                  <HighlightedCode language="json" code={JSON.stringify(headers.data, null, 2)} class={cx(CODE_BLOCK, "bg-muted/30")} codeStyle={CODE_TEXT} wrap />
                </ScrollableOverlay>
              </Labelled>
            ) : null}
            {body ? (
              <Labelled label={t("chat.permissionCard.body")}>
                <ScrollableOverlay outerClass="max-h-32">
                  <HighlightedCode language="text" code={body} class={cx(CODE_BLOCK, "bg-muted/30")} codeStyle={CODE_TEXT} wrap />
                </ScrollableOverlay>
              </Labelled>
            ) : null}
            {timeout || format ? (
              <Text testID={part(props.testID, "fetch-options")} class={cx(META, "text-muted-foreground")}>
                {[timeout ? `Timeout: ${timeout}ms` : "", format ? `Response format: ${format}` : ""].filter(Boolean).join(" • ")}
              </Text>
            ) : null}
          </>
        );
      }
      const genericContent = firstMeta(metadata, ["command", "content", "action", "operation"]);
      const description = getMeta(metadata, "description");
      return (
        <>
          {description ? <Text testID={part(props.testID, "description")} class={cx(META, "mb-2 text-muted-foreground")}>{description}</Text> : null}
          {!genericContent && props.sourceCommand ? <BashBlock code={props.sourceCommand} class="mb-2" testID={part(props.testID, "command")} /> : null}
          {genericContent ? (
            <Labelled label={t("chat.permissionCard.action")}>
              <ScrollableOverlay outerClass="max-h-32">
                <Text testID={part(props.testID, "action")} class={cx(META, "rounded bg-muted/30 px-2 py-1 font-mono")} style={{ writingDirection: "ltr" }}>{genericContent}</Text>
              </ScrollableOverlay>
            </Labelled>
          ) : null}
          {Object.keys(metadata).length > 0 && !summary.metadataExplained && !genericContent && !description
            ? <MetadataDetails metadata={metadata} testID={part(props.testID, "details")} />
            : null}
        </>
      );
    };

    return (
      <>
        {held ? (
          <View testID={part(props.testID, "held")} class="flex-row items-start gap-2 border-b border-edge-muted px-2 py-1.5 text-status-warning">
            <Icon name="shield-keyhole" class="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            <Text class={cx(META, "text-status-warning")}>
              {`${t("chat.permissionCard.heldBySafetyNet")}${held.kind ? ` · ${translate(safetyKindLabelKey(held.kind))}` : ""}`}
            </Text>
          </View>
        ) : null}
        <View testID={part(props.testID, "body")} class="px-2 py-2">
          {permission.message && !held ? (
            <Text testID={part(props.testID, "message")} class={cx(META, "mb-2 text-foreground/80")}>{permission.message}</Text>
          ) : null}
          <View class="mb-2">
            <Text testID={part(props.testID, "summary")} class={cx(META, "font-medium text-foreground")}>
              {summary.tool ? translate(summary.titleKey, { tool: summary.tool }) : translate(summary.titleKey)}
              {summary.scope ? (
                <Text class="font-normal text-muted-foreground">{` ${t("chat.permissionCard.summary.inPath", { path: displayPath(summary.scope) })}`}</Text>
              ) : null}
            </Text>
            {targets.length > 0 ? (
              <View class="mt-1 gap-0.5">
                {targets.map((target, index) => (
                  <Text testID={part(props.testID, `target-${index}`)} class={cx(META, "font-mono")}>
                    {target.labelKey ? (
                      <Text class="font-sans text-foreground">{translate(target.labelKey)}</Text>
                    ) : target.file ? (
                      <>
                        <Text class="text-muted-foreground">{`${showTarget(target)}/`}</Text>
                        <Text class="text-foreground">{target.file}</Text>
                      </>
                    ) : (
                      <Text class="text-foreground">{showTarget(target)}</Text>
                    )}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
          {toolContent()}
        </View>
      </>
    );
  };
}

type AlwaysLabel = { label: string; full: string | undefined };

const alwaysLabelOf = (patterns: readonly string[]): AlwaysLabel => {
  if (patterns.length === 0) return { label: t("chat.permissionCard.alwaysAllow"), full: undefined };
  const shown = patterns.slice(0, 2).join(", ");
  return {
    label: t("chat.permissionCard.alwaysAllowPatterns", { patterns: patterns.length > 2 ? `${shown}...` : shown }),
    full: t("chat.permissionCard.alwaysAllowPatterns", { patterns: patterns.join(", ") }),
  };
};

const INLINE_ROW = "min-h-[32px] w-full flex-row items-center gap-1.5 rounded px-3 py-1.5 disabled:opacity-50 sm:min-h-0 sm:w-auto sm:gap-1 sm:px-2 sm:py-1";
const INLINE_ICON = "h-3.5 w-3.5 flex-shrink-0 sm:h-3 sm:w-3";

export function PermissionActions(props: PermissionActionsProps) {
  return () => {
    const disabled = props.isResponding || props.offline === true;
    const always = alwaysLabelOf(props.savePatterns ?? []);
    const hasSave = always.full !== undefined;
    const canSave = props.canSave === true;
    const hint = (action: keyof PermissionShortcutHints, name: string) => {
      const shortcut = props.shortcutHints?.[action];
      return shortcut ? <Text testID={part(props.testID, `${name}-shortcut`)} class="ms-1 hidden text-[12px] leading-[17px] opacity-60 sm:flex">{shortcut}</Text> : null;
    };
    const reason = props.offline ? (
      <Text testID={part(props.testID, "offline")} class={cx(META, "text-muted-foreground")}>{t("connection.unavailable.reconnectToSubmit")}</Text>
    ) : null;

    if (props.variant === "dock") {
      return (
        <View testID={props.testID} class="flex-row flex-wrap items-center gap-1.5 px-3 pb-2 pt-1">
          <Button testID={part(props.testID, "deny")} variant="ghost" size="xs" disabled={disabled} onPress={() => props.onRespond("reject")} class="text-status-error">
            <Icon name="close" class="size-3.5" />
            <Text>{t("chat.permissionCard.deny")}</Text>
            {hint("permission_deny", "deny")}
          </Button>
          {reason}
          <View class="min-w-0 flex-1" />
          {canSave ? (
            <View tooltip={always.full ? <Text>{always.full}</Text> : undefined}>
              <Button testID={part(props.testID, "always")} variant="outline" size="xs" disabled={disabled} onPress={() => props.onRespond("always")}>
                <Icon name="time" class="size-3.5" />
                <Text class="max-w-[180px] truncate">{always.label}</Text>
                {!hasSave ? hint("permission_allow_always", "always") : null}
              </Button>
            </View>
          ) : null}
          <Button testID={part(props.testID, "once")} size="xs" disabled={disabled} onPress={() => props.onRespond("once")}>
            <Icon name={props.isResponding ? "loader-4" : "check"} class="size-3.5" />
            <Text>{t("chat.permissionCard.allowOnce")}</Text>
            {hint("permission_allow_once", "once")}
          </Button>
        </View>
      );
    }

    const row = (name: string, response: PermissionReply, tone: string, icon: "check" | "time" | "close", label: JSX.Element, shortcut: JSX.Element | null, tooltip?: string) => (
      <View
        testID={part(props.testID, name)}
        role="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => props.onRespond(response)}
        tooltip={tooltip ? <Text>{tooltip}</Text> : undefined}
        class={cx(INLINE_ROW, tone)}
      >
        <Icon name={icon} class={INLINE_ICON} />
        {label}
        {shortcut}
      </View>
    );

    return (
      <View testID={props.testID} class="gap-1.5 border-t border-edge-muted px-2 pb-2 pt-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:pb-1.5 sm:pt-1">
        {reason}
        {row("once", "once", "bg-status-success/10 text-status-success hover:bg-status-success/20",
          "check", <Text class={cx(META, "font-medium text-status-success")}>{t("chat.permissionCard.allowOnce")}</Text>, hint("permission_allow_once", "once"))}
        {canSave
          ? row("always", "always", "bg-muted/50 text-muted-foreground hover:bg-muted/70",
            "time", <Text class={cx(META, "max-w-[180px] truncate font-medium text-muted-foreground")}>{always.label}</Text>,
            !hasSave ? hint("permission_allow_always", "always") : null, always.full)
          : null}
        {row("deny", "reject", "bg-status-error/10 text-status-error hover:bg-status-error/20",
          "close", <Text class={cx(META, "font-medium text-status-error")}>{t("chat.permissionCard.deny")}</Text>, hint("permission_deny", "deny"))}
        {props.isResponding ? (
          <View testID={part(props.testID, "responding")} class="w-full items-center py-1 sm:ms-auto sm:w-auto sm:py-0">
            <View class="h-3 w-3 rounded-full border border-primary border-t-transparent" />
          </View>
        ) : null}
      </View>
    );
  };
}

export function PermissionCard(props: PermissionCardProps) {
  const ownResponded = signal(false);
  const response = (): PermissionResponseState => props.permissionResponse ?? {
    isResponding: false,
    hasResponded: ownResponded(),
    respond: (reply) => {
      ownResponded.set(true);
      props.onResponse?.(reply);
    },
  };
  return () => {
    if (response().hasResponded) return null;
    const tool = getPermissionToolPresentation(props.permission);
    return (
      <View testID={props.testID} class="-mt-1 w-full pb-2 pt-0">
        <View class="w-full max-w-[768px] self-center">
          <View class="rounded-xl border border-edge-muted bg-muted/10">
            <View testID={part(props.testID, "header")} class="flex-row items-center justify-between border-b border-edge-muted bg-muted/5 px-2 py-1.5">
              <View class="flex-row items-center gap-2">
                <Icon name="question" class="h-3.5 w-3.5 text-status-warning" />
                <Text testID={part(props.testID, "title")} class={cx(META, "font-medium text-muted-foreground")}>{t("chat.permissionCard.title")}</Text>
                {props.isFromSubagent ? (
                  <Text testID={part(props.testID, "subagent")} class="rounded bg-foreground/5 px-1.5 py-0.5 text-[12px] leading-[17px] text-muted-foreground">
                    {t("chat.questionCard.fromSubagent")}
                  </Text>
                ) : null}
              </View>
              <View class="flex-row items-center gap-1.5">
                {tool.icon}
                <Text testID={part(props.testID, "tool")} class={cx(META, "font-medium text-muted-foreground")}>{tool.name}</Text>
              </View>
            </View>
            <PermissionRequestContent permission={props.permission} {...props.content} testID={part(props.testID, "content")} />
            <PermissionActions
              permission={props.permission}
              {...props.actions}
              isResponding={response().isResponding}
              onRespond={(reply) => response().respond(reply)}
              variant="inline"
              testID={part(props.testID, "actions")}
            />
          </View>
        </View>
      </View>
    );
  };
}
