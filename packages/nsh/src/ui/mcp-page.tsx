import { Clipboard, computed, effect, signal, Text, untracked, View } from "nsh";
import { onFieldLeave } from "../host/focus";
import { touchType } from "../host/touch-type";
import type { JSX } from "nsh";
import { Input as BaseInput } from "nsh/base";

import { MCP_DRAFT_OAUTH_UNSET, normalizeMcpServerName } from "@/components/sections/mcp/mcpDraft";
import { parseShellCommand } from "@/components/sections/mcp/parseShellCommand";
import type { McpDraft, McpProtocol, useMcpConfigStore } from "@/stores/useMcpConfigStore";

import {
  AUTOSAVE_SAVED,
  AUTOSAVE_UNCHANGED,
  autosaveFailed,
  useAutosave,
  type AutosaveResult,
} from "../ported/components/sections/shared/SettingsAutosave";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges, Input } from "./input/input";
import { McpAdvancedSharingFields } from "./mcp-advanced-sharing-fields";
import { CommandTextarea } from "./mcp-command-textarea";
import { McpGrid } from "./mcp-grid";
import { McpOAuthSignIn } from "./mcp-o-auth-sign-in";
import { Select } from "./select";
import { SettingsBackButton } from "./settings-cards";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsLegacyFormatNote } from "./settings-legacy-format-note";
import { SettingsPageLayout } from "./settings-page-layout";
import { SETTINGS_FIELD_LABEL_CLASS, SettingsCheckboxRow, SettingsFieldRow, SettingsGroupTitle, SettingsSection } from "./settings-section";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { t } from "../lib/i18n";

export type McpPageServer = { draft: McpDraft; isNew: boolean; legacy?: boolean; path?: string | null };
type Runtime = {
  rawStatus?: string;
  status?: string;
  error?: string;
  blocked: boolean;
  policyReady: boolean;
  oauthConfigured: boolean;
  oauthMethods: number;
  reconnecting: boolean;
};
type McpMutations = Pick<ReturnType<typeof useMcpConfigStore.getState>, "createMcp" | "updateMcp" | "deleteMcp">;
type ImportResult = { ok: true; draft: McpDraft } | { ok: false; error: string };
export type McpPageProps = {
  server?: McpPageServer | null;
  directory?: string | null;
  runtimeKey?: string;
  runtime?: Runtime;
  hasCheckout?: boolean;
  isRemoteDirectory?: boolean;
  names?: readonly string[];
  mutations?: McpMutations;
  onBack?: () => void;
  onCreated?: (name: string) => void;
  refreshStatus?: (directory: string | null, silent: boolean) => void | Promise<void>;
  changeConnection?: (name: string, directory: string | null, mode: "connect" | "disconnect" | "test") => Promise<{ status?: string; error?: string; warning?: string }>;
  automaticReconnectAllowed?: (allowed: boolean) => void;
  skipReconnect?: () => void;
  captureDraft?: () => { draftActive: () => boolean; runtimeActive: () => boolean };
  grid?: JSX.Element;
  importDraft?: (source: string, current: McpDraft, isNew: boolean) => ImportResult;
  readClipboard?: () => Promise<string>;
  testID?: string;
};
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const EMPTY: McpDraft = { ...MCP_DRAFT_OAUTH_UNSET, name: "", scope: "user", type: "local", command: [], url: "", environment: [], headers: [], oauthAuthServerMetadataUrl: "", protocol: "auto", timeoutStartup: "", timeoutCatalog: "", timeoutExecution: "", codemode: "default", pool: "default", disabled: false };
const PROTOCOL = { legacy: "settings.mcp.page.advanced.protocolOption.legacy", auto: "settings.mcp.page.advanced.protocolOption.auto", "2026-07-28": "settings.mcp.page.advanced.protocolOption.revision20260728" } as const;
const protocolOf = (value: string): McpProtocol | null => value === "legacy" || value === "auto" || value === "2026-07-28" ? value : null;

function metadataError(draft: McpDraft) {
  const address = draft.type === "remote" ? draft.oauthAuthServerMetadataUrl.trim() : "";
  if (!address) return null;
  try { if (["http:", "https:"].includes(new URL(address).protocol)) return null; } catch { return t("settings.mcp.page.advanced.oauthMetadataUrlInvalid"); }
  return t("settings.mcp.page.advanced.oauthMetadataUrlInvalid");
}
function validate(draft: McpDraft, remote: boolean) {
  if (!remote && draft.type === "local" && !draft.command.some(Boolean)) return t("settings.mcp.page.toast.localCommandRequired");
  if (!remote && draft.type === "remote" && !draft.url.trim()) return t("settings.mcp.page.toast.remoteUrlRequired");
  return metadataError(draft);
}
const cleaned = (draft: McpDraft): McpDraft => ({ ...draft, cwd: draft.type === "local" ? draft.cwd ?? "" : "", oauthAuthServerMetadataUrl: draft.type === "remote" ? draft.oauthAuthServerMetadataUrl : "" });
const snapshot = (draft: McpDraft) => {
  const { type, command, cwd, url, environment, headers, timeoutStartup, timeoutCatalog, timeoutExecution, codemode, pool, protocol, oauthAuthServerMetadataUrl, disabled } = cleaned(draft);
  return JSON.stringify([type, command, cwd, url, environment, headers, timeoutStartup, timeoutCatalog, timeoutExecution, codemode, pool ?? "default", protocol, oauthAuthServerMetadataUrl, disabled]);
};
const carriedOAuth = ({ oauthEnabled, oauthClientId, oauthClientSecret, oauthScope, oauthRedirectUri, oauthCallbackPort }: McpDraft) =>
  ({ oauthEnabled, oauthClientId, oauthClientSecret, oauthScope, oauthRedirectUri, oauthCallbackPort });
const numeric = (value: string) => value.replace(/[^0-9.eE+-]/g, "");
const duration = (value: string) => {
  const ms = Number(value);
  return !Number.isFinite(ms) || ms <= 0 ? null : ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
};
function summary(draft: McpDraft) {
  const startup = draft.type === "local" ? duration(draft.timeoutStartup) : null;
  const catalog = duration(draft.timeoutCatalog);
  const execution = duration(draft.timeoutExecution);
  return [draft.type === "remote" && draft.headers.length ? `${draft.headers.length} ${t("settings.mcp.page.advanced.headers")}` : null,
    startup && t("settings.mcp.page.advanced.summary.startup", { value: startup }), catalog && t("settings.mcp.page.advanced.summary.catalog", { value: catalog }), execution && t("settings.mcp.page.advanced.summary.execution", { value: execution }),
    draft.codemode === "on" ? t("settings.mcp.page.advanced.summary.codemodeOn") : draft.codemode === "off" ? t("settings.mcp.page.advanced.summary.codemodeOff") : null,
    draft.pool === "on" ? t("settings.mcp.page.advanced.summary.poolOn") : draft.pool === "off" ? t("settings.mcp.page.advanced.summary.poolOff") : null,
    draft.type === "local" ? draft.cwd?.trim() : null, draft.protocol !== "auto" ? t(PROTOCOL[draft.protocol]) : null].filter(Boolean).join(" · ");
}

function statusDescription(status: string | undefined, error: string | undefined) {
  switch (status) {
    case "connected": return t("settings.mcp.page.status.description.connected");
    case "failed": return error?.trim() || t("settings.mcp.page.status.description.failedDefault");
    case "needs_auth": return error?.trim() || t("settings.mcp.page.status.description.needsAuth");
    case "disabled": return t("settings.mcp.page.status.description.disabled");
    case "blocked": return t("settings.mcp.page.status.description.blockedByPolicy");
    default: return t("settings.mcp.page.status.description.default");
  }
}

function Status(props: { status?: string; enabled: boolean; pill?: boolean }) {
  return () => {
    if (!props.status || !props.enabled) return null;
    const colors = props.status === "connected" ? "text-status-success" : props.status === "failed" ? "text-status-error" : ["needs_auth", "blocked"].includes(props.status) ? "text-status-warning" : "text-muted-foreground";
    const background = props.status === "connected" ? "bg-status-success/10" : props.status === "failed" ? "bg-status-error/10" : ["needs_auth", "blocked"].includes(props.status) ? "bg-status-warning/10" : "";
    const label = props.status === "connected" ? t("settings.mcp.page.status.label.connected") : props.status === "failed" ? t("settings.mcp.page.status.label.failed")
      : props.status === "needs_auth" ? t("settings.mcp.page.status.label.needsAuth") : props.status === "blocked" ? t("settings.mcp.grid.status.blockedByPolicy") : props.status;
    return <Text class={`${MICRO} font-medium ${colors} ${props.pill ? `rounded-full px-2 py-0.5 ${background}` : ""}`}>{`● ${label}`}</Text>;
  };
}

type Pair = { key: string; value: string };
function pairsFrom(raw: string): Pair[] {
  return raw.split("\n").flatMap((line) => {
    const text = line.trim();
    const equal = text.indexOf("=");
    if (equal <= 0 || text.startsWith("#")) return [];
    const key = text.slice(0, equal).trim();
    const value = text.slice(equal + 1).trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    return key ? [{ key, value: quoted ? value.slice(1, -1) : value }] : [];
  });
}
const MONO_CH = 0.6 * 12.5;
function ValueEditor(props: { pairs: Pair[]; change: (pairs: Pair[]) => void; commit: () => void; header: boolean; clipboard: () => Promise<string> }) {
  const revealed = signal<ReadonlySet<number>>(new Set());
  const gridWidth = signal(0);
  const keyPlaceholder = () => t(props.header ? "settings.mcp.page.advanced.headerNamePlaceholder" : "settings.mcp.page.env.keyPlaceholder");
  const keyWidth = () => {
    const longest = props.pairs.reduce((max, { key }) => Math.max(max, key.length), keyPlaceholder().length);
    const wanted = Math.max(144, (longest + 1) * MONO_CH + 20);
    return gridWidth() > 0 ? Math.min(wanted, gridWidth() / 2) : wanted;
  };
  const update = (i: number, change: Partial<Pair>) => props.change(props.pairs.map((pair, at) => at === i ? { ...pair, ...change } : pair));
  const paste = async () => {
    try {
      const parsed = pairsFrom(await props.clipboard());
      if (!parsed.length) { toast.error(t("settings.mcp.page.toast.noKeyValuePairsFound")); return; }
      const values = [...props.pairs];
      for (const pair of parsed) {
        const at = values.findIndex(({ key }) => key === pair.key);
        if (at === -1) values.push(pair); else values[at] = pair;
      }
      props.change(values); props.commit();
      toast.success(t("settings.mcp.page.toast.importedVariablesCount", { count: parsed.length }));
    } catch { toast.error(t("settings.mcp.page.toast.clipboardReadFailed")); }
  };
  return <View class="gap-2">
    <View class="gap-1.5" onLayout={({ bounds }) => gridWidth.set(bounds.size.width)}>
    <View class="mb-0.5 flex-row items-center gap-x-2">
      <Text class={`${MICRO} shrink-0 text-muted-foreground`} style={props.pairs.length ? { width: keyWidth() } : undefined}>{t("settings.mcp.page.env.key")}</Text>
      <View class="min-w-0 flex-1 flex-row flex-wrap items-center justify-between gap-x-2">
        <Text class={`${MICRO} text-muted-foreground`}>{t("settings.mcp.page.env.value")}</Text>
        <Tooltip content={t(props.header ? "settings.mcp.page.advanced.pasteHeadersTitle" : "settings.mcp.page.env.pasteEnvTitle")}>
          <Button size="xs" variant="ghost" class="gap-1 font-normal text-muted-foreground" onPress={() => void paste()}><Icon name="clipboard" class="size-4" /><Text>{t(props.header ? "settings.mcp.page.advanced.pasteHeaders" : "settings.mcp.page.env.pasteEnv")}</Text></Button>
        </Tooltip>
      </View>
    </View>
    <Each of={props.pairs} key="index">{(pair, index) => {
      const show = () => revealed().has(index());
      const visit = onFieldLeave(() => props.commit());
      const displayLabel = () => t(show() ? "settings.mcp.page.env.hide" : "settings.mcp.page.env.show");
      return <View class="flex-row items-center gap-2">
        <View class="shrink-0" style={{ width: keyWidth() }}><Input value={pair().key} onBlur={props.commit} onChange={(value) => update(index(), { key: props.header ? value.trimStart() : value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })}
          label={t("settings.mcp.page.env.key")} placeholder={keyPlaceholder()} class="w-full" inputClass={`font-mono ${META}`} /></View>
        <View class={`${FIELD_SURFACE} h-8 min-w-0 flex-1 flex-row items-center px-2.5`}>
          <FieldEdges radius={7} /><BaseInput submitBehavior="submit" value={pair().value} masked={!show()} autoComplete="off" autoCorrect={false} autoCapitalize="none" onFocus={visit.onFocus} onBlur={visit.onBlur}
            accessibilityLabel={t("settings.mcp.page.env.value")} placeholder={t("settings.mcp.page.env.valuePlaceholder")} onChange={({ value }) => update(index(), { value })} class={`h-7 min-w-0 flex-1 font-mono ${META}`} />
          <Button size="xs" variant="ghost" class="size-6 px-0" accessibilityLabel={displayLabel()} onPress={() => {
            const next = new Set(untracked(revealed)); if (!next.delete(index())) next.add(index()); revealed.set(next);
          }}><Icon name={show() ? "eye-off" : "eye"} class="size-3.5" /></Button>
        </View>
        <Button size="sm" variant="ghost" class="size-7 px-0 text-muted-foreground hover:text-status-error" accessibilityLabel={t("settings.mcp.page.env.removeVariableAria")} onPress={() => {
          const i = index();
          revealed.set(new Set([...untracked(revealed)].filter((at) => at !== i).map((at) => at > i ? at - 1 : at)));
          props.change(props.pairs.filter((_, at) => at !== i)); props.commit();
        }}><Icon name="delete-bin" class="size-4" /></Button>
      </View>;
    }}</Each>
    </View>
    <Button variant="outline" size="xs" class="self-start gap-1.5 font-normal" onPress={() => props.change([...props.pairs, { key: "", value: "" }])}><Icon name="add" class="size-4" /><Text>{t("settings.mcp.page.env.addVariable")}</Text></Button>
    {props.pairs.some(({ value }) => value) ? <Text class={`${MICRO} text-muted-foreground`}>{t("settings.mcp.page.env.plainTextWarning")}</Text> : null}
  </View>;
}

export function McpPage(props: McpPageProps) {
  const form = signal(untracked(() => props.server?.draft ?? EMPTY));
  const advanced = signal(false);
  const importing = signal(false);
  const importText = signal("");
  const importError = signal<string | null>(null);
  const deleteOpen = signal(false);
  const activity = signal<"create" | "delete" | "connect" | "disconnect" | "test" | null>(null);
  const oauthRun = signal(0);
  const oauthActive = signal(false);
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const dir = () => props.directory ?? null;
  const identity = () => JSON.stringify([props.runtimeKey, dir(), props.server?.draft.name, props.server?.isNew]);
  const clipboard = () => props.readClipboard?.() ?? Clipboard.readText();
  let key = "";
  let record = { saved: "" };
  effect(() => {
    const next = props.server?.draft;
    const selected = identity();
    untracked(() => {
      if (selected !== key) {
        key = selected;
        record = { saved: "" };
        oauthRun.set(0); oauthActive.set(false); advanced.set(false); activity.set(null); deleteOpen.set(false); importing.set(false);
      } else if (next && record.saved && snapshot(form()) !== record.saved) {
        form.set({ ...form(), ...carriedOAuth(next) });
        return;
      }
      form.set(next ?? EMPTY);
      record.saved = next ? snapshot(next) : "";
    });
  });
  effect(() => {
    const runtime = props.runtime;
    const allowed = Boolean(props.server && !props.server.isNew && runtime?.oauthConfigured && runtime.policyReady && !runtime.blocked
      && !props.server.draft.disabled && !form().disabled && !oauthRun() && !oauthActive() && !activity());
    props.automaticReconnectAllowed?.(allowed);
    return () => props.automaticReconnectAllowed?.(false);
  });
  effect(() => {
    const directory = dir();
    untracked(() => { void props.refreshStatus?.(directory, true); });
  });

  const prepareSave = () => {
    const { server, mutations } = props;
    const directory = dir();
    const draft = cleaned(form());
    const value = snapshot(draft);
    const selected = identity();
    const invalid = validate(draft, props.isRemoteDirectory === true);
    const item = record;
    return async (): Promise<AutosaveResult> => {
      if (!server || server.isNew || !item.saved || value === item.saved || !mutations) return AUTOSAVE_UNCHANGED;
      if (invalid) return autosaveFailed(invalid);
      const result = await mutations.updateMcp(server.draft.name, draft, directory);
      if (!result.ok) return autosaveFailed(t("settings.mcp.page.toast.saveFailed"));
      item.saved = value;
      if (untracked(identity) !== selected) return AUTOSAVE_SAVED;
      await props.refreshStatus?.(directory, true);
      return result.reloadFailed
        ? autosaveFailed(result.warning || result.message || t("settings.mcp.page.toast.savedReloadFailed"))
        : AUTOSAVE_SAVED;
    };
  };
  const autosave = useHook(() => useAutosave(prepareSave(), identity()));
  const commit = () => autosave().requestSave();
  const patch = (values: Partial<McpDraft>) => form.set({ ...untracked(form), ...values });
  const setting = (values: Partial<McpDraft>) => { patch(values); commit(); };
  const back = () => { commit(); props.onBack?.(); };
  const create = async () => {
    const draft = cleaned(untracked(form));
    const name = draft.name.trim();
    const directory = dir();
    if (!props.mutations || untracked(activity)) return;
    const invalid = !name ? t("settings.mcp.page.toast.nameRequired") : props.names?.includes(name) ? t("settings.mcp.page.toast.serverNameExists") : validate(draft, false);
    if (invalid) { toast.error(invalid); return; }
    const selected = identity();
    const guard = props.captureDraft?.() ?? { draftActive: () => true, runtimeActive: () => true };
    activity.set("create");
    try {
      const result = await props.mutations.createMcp({ ...draft, name }, directory);
      if (!guard.draftActive()) return;
      if (!result.ok) { toast.error(t("settings.mcp.page.toast.unexpectedError")); return; }
      props.onCreated?.(name);
      await props.refreshStatus?.(directory, true);
      if (!guard.runtimeActive()) return;
      if (result.reloadFailed) {
        toast.warning(result.message || t("settings.mcp.page.toast.serverCreatedReloadFailed"), { description: result.warning || t("settings.mcp.page.toast.retryRefreshHint") });
      } else toast.success(result.message || t("settings.mcp.page.toast.serverCreatedReloading"));
    } catch (error) {
      if (guard.runtimeActive()) toast.error(error instanceof Error ? error.message : t("settings.mcp.page.toast.unexpectedError"));
    } finally { if (selected === identity()) activity.set(null); }
  };
  const remove = async () => {
    const name = props.server?.draft.name;
    if (!props.mutations || !name || untracked(activity)) return;
    const selected = identity();
    const runtime = props.runtimeKey;
    activity.set("delete");
    try {
      const result = await props.mutations.deleteMcp(name, dir());
      if (props.runtimeKey !== runtime) return;
      if (!result.ok) { toast.error(t("settings.mcp.page.toast.deleteFailed")); return; }
      if (selected === identity()) { deleteOpen.set(false); props.onBack?.(); }
      if (result.reloadFailed) {
        toast.warning(result.message || t("settings.mcp.page.toast.serverDeletedReloadFailed", { name }), { description: result.warning || t("settings.mcp.page.toast.refreshListIfStale") });
      } else toast.success(result.message || t("settings.mcp.page.toast.serverDeleted", { name }));
    } catch (error) {
      if (props.runtimeKey === runtime) toast.error(error instanceof Error ? error.message : t("settings.mcp.page.toast.unexpectedError"));
    } finally { if (selected === identity()) activity.set(null); }
  };
  const connect = async (action: "connect" | "disconnect" | "test") => {
    const server = props.server;
    if (!server || server.isNew || props.runtime?.reconnecting || props.runtime?.blocked || untracked(form).disabled || untracked(activity)) return;
    const selected = identity();
    props.skipReconnect?.();
    activity.set(action);
    try {
      const result = await props.changeConnection?.(server.draft.name, dir(), action);
      if (selected !== identity() || !result) return;
      if (result.warning) toast.warning(result.warning);
      else if (result.error || result.status === "failed") toast.error(result.error || t(action === "test" ? "settings.mcp.page.toast.connectionTestFailed" : "settings.mcp.page.toast.connectionFailed"));
      else if (action === "disconnect") toast.success(t("settings.mcp.page.toast.disconnected"));
      else if (result.status === "connected") toast.success(t(action === "test" ? "settings.mcp.page.toast.connectionTestSucceeded" : "settings.mcp.page.toast.connected"));
      else if (result.status === "needs_auth") toast.message(t("settings.mcp.page.toast.connectionNeedsAuthorization"));
      else toast.message(t(action === "test" ? "settings.mcp.page.toast.connectionTestFinished" : "settings.mcp.page.toast.connectionAttemptFinished"));
      if (action !== "test") await props.refreshStatus?.(dir(), true);
    } catch (error) { if (selected === identity()) toast.error(error instanceof Error ? error.message : t(action === "test" ? "settings.mcp.page.toast.connectionTestFailed" : "settings.mcp.page.toast.connectionFailed")); }
    finally { if (selected === identity()) activity.set(null); }
  };
  const oauthConnected = async () => { oauthRun.set(0); await connect("connect"); };
  const oauthStart = () => oauthRun.set(untracked(oauthRun) + 1);
  const setImport = (open: boolean) => { importText.set(""); importError.set(null); importing.set(open); };
  const importConfig = () => {
    const result = props.importDraft?.(untracked(importText), untracked(form), props.server?.isNew ?? false);
    if (!result) return;
    if (!result.ok) { importError.set(result.error); return; }
    form.set(result.draft); setImport(false); toast.success(t("settings.mcp.page.toast.configImported"));
  };
  const paste = async () => {
    try { importText.set(await clipboard()); importError.set(null); } catch { toast.error(t("settings.mcp.page.toast.clipboardReadFailed")); }
  };

  const shown = computed(() => props.server != null);
  const server = computed<McpPageServer | null>((previous) => props.server ?? previous ?? null);
  const serverName = computed(() => server()?.draft.name ?? "");
  const fresh = computed(() => server()?.isNew === true);
  const status = computed(() => props.runtime?.blocked ? "blocked" : props.runtime?.status ?? props.runtime?.rawStatus);
  const connected = computed(() => props.runtime?.rawStatus === "connected");
  const methods = () => props.runtime?.oauthMethods ?? 0;
  const signInAgain = computed(() => status() === "failed" && methods() > 0);
  const authorize = computed(() => methods() > 0 && !signInAgain() && status() !== "needs_auth" && status() !== "blocked");
  const signIn = computed(() => !props.runtime?.reconnecting && (status() === "needs_auth" || oauthRun() > 0 || oauthActive()));
  const disabled = computed(() => form().disabled || !!props.runtime?.reconnecting);
  const showDetails = computed(() => status() === "failed" || status() === "needs_auth" || status() === "blocked" || oauthRun() > 0 || oauthActive());
  const remote = computed(() => form().type === "remote");
  const advancedSummary = computed(() => summary(form()));
  const invalid = computed(() => metadataError(form()));
  const hasEnvironment = computed(() => form().environment.length > 0);

  const page = () => {
    const timeoutRow = (field: "timeoutStartup" | "timeoutCatalog" | "timeoutExecution", label: string, hint: string, placeholder: string) => <SettingsFieldRow label={label} info={hint} alignEnd={false}>
      <Input testID={part(field)} value={form()[field]} label={label} placeholder={placeholder} onChange={(value) => patch({ [field]: numeric(value) })} onBlur={commit} size="compact" class="w-32" inputClass="font-mono" />
    </SettingsFieldRow>;
    const testButton = (full: boolean) => <Button testID={part("test")} variant={full ? "outline" : "ghost"} size="xs" class={full ? "ms-auto font-normal" : "font-normal text-muted-foreground"}
      disabled={disabled() || activity() === "test" || !!props.runtime?.blocked} onPress={() => void connect("test")} label={t(activity() === "test" ? "settings.mcp.page.actions.testing" : full ? "settings.mcp.page.actions.testConnection" : "settings.mcp.page.actions.test")} />;
    const header = () => !fresh() ? <View class="flex-row flex-wrap items-center gap-2">
      {signInAgain() ? <Button testID={part("sign-in-again")} size="xs" disabled={disabled()} onPress={oauthStart} label={t("settings.mcp.page.actions.signInAgain")} />
        : <Button testID={part("connect")} size="xs" variant={connected() ? "outline" : "default"} disabled={disabled() || activity() === "connect" || activity() === "disconnect" || !!props.runtime?.blocked} onPress={() => void connect(connected() ? "disconnect" : "connect")}
            label={t(activity() === "connect" || activity() === "disconnect" ? "settings.mcp.page.actions.working" : connected() ? "settings.mcp.page.actions.disconnect" : "settings.mcp.page.actions.connect")} />}
      {authorize() ? <Button testID={part("authorize")} variant="outline" size="xs" disabled={disabled()} onPress={oauthStart} label={t("settings.mcp.page.actions.authorize")} /> : null}
      {connected() ? testButton(false) : null}
    </View> : null;
    const deleteTitle = () => t("settings.mcp.page.deleteDialog.title", { name: serverName() });
    const deleteDescription = () => `${t("settings.mcp.page.deleteDialog.descriptionPrefix")} opencode.json. ${t("settings.mcp.page.deleteDialog.descriptionSuffix")}`;
    return <View testID={props.testID} class="h-full min-h-0 w-full">
      <SettingsPageLayout title={fresh() ? t("settings.mcp.page.header.newServer") : serverName()} titleLeading={<SettingsBackButton label={t("settings.mcp.page.back")} onClick={back} />}
        description={fresh() ? t("settings.mcp.page.header.configureNewServer") : t("settings.mcp.page.header.transport", { type: t(remote() ? "settings.mcp.page.transport.remote" : "settings.mcp.page.transport.local") })}
        titleAccessory={!fresh() ? <Status status={status()} enabled={!form().disabled} pill /> : null} headerEnd={header()}>
        {!fresh() ? <SettingsLegacyFormatNote legacy={server()?.legacy === true} path={server()?.path} /> : null}
        {!fresh() && showDetails() ? <SettingsSection><View class={`gap-4 rounded-[8px] p-3 ${status() === "failed" ? "bg-status-error-background" : status() === "needs_auth" || status() === "blocked" ? "bg-status-warning-background" : "bg-oc-tile"}`}>
          <View class="gap-1"><View class="flex-row flex-wrap items-center gap-x-2 gap-y-1"><Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.mcp.page.status.runtimeStatus")}</Text><Status status={status()} enabled={!form().disabled} />{!connected() ? testButton(true) : null}</View>
            <Text class={`${META} text-muted-foreground`}>{statusDescription(status(), props.runtime?.error)}</Text>
            <Text class={`${MICRO} text-muted-foreground`}>{form().scope === "project" ? t("settings.mcp.page.status.projectScopedTo", { directory: dir() ?? t("settings.mcp.page.status.activeProject") }) : t("settings.mcp.page.status.userScoped")}</Text></View>
          {signIn() ? <Each of={[oauthRun()]}>{() => <McpOAuthSignIn serverName={serverName()} directory={dir()} onConnected={oauthConnected} onActiveChange={(active: boolean) => oauthActive.set(active)}
            autoStart={oauthRun() > 0} showStartButton={oauthRun() === 0 || methods() > 1} connectLabel={oauthRun() === 0 ? t("settings.mcp.page.actions.signIn") : undefined} />}</Each> : null}
        </View></SettingsSection> : null}
        <SettingsSection title={t("settings.mcp.page.server.title")} settingsItem="mcp.server" titleAccessory={fresh() ? <Tooltip content={t("settings.mcp.page.server.importJsonTitle")}>
          <Button testID={part("import")} size="xs" variant="ghost" class="gap-1.5 font-normal text-muted-foreground" onPress={() => setImport(true)}><Icon name="file-code" class="size-4" /><Text>{t("settings.mcp.page.server.importJson")}</Text></Button>
        </Tooltip> : null}>
          {fresh() ? <SettingsFieldRow label={t("settings.mcp.page.server.name")} controlClass="flex-wrap @xl:w-auto @xl:flex-1">
            <Input testID={part("name")} value={form().name} onChange={(value) => patch({ name: normalizeMcpServerName(value) })} label={t("settings.mcp.page.server.name")} placeholder={t("settings.mcp.page.server.namePlaceholder")} class="w-48 min-w-0" inputClass="font-mono" size="compact" autoFocus />
            <Select label={t("settings.plugins.page.field.scope")} value={form().scope} onValueChange={(value) => { if (value === "user" || value === "project") patch({ scope: value }); }} options={[
              { value: "user", title: t("settings.mcp.page.scope.everywhere") }, { value: "project", title: t("settings.mcp.page.scope.thisProject"), disabled: !props.hasCheckout },
            ]} renderValue={(option) => <View class="flex-row items-center gap-1.5"><Icon name={form().scope === "user" ? "user-3" : "folder"} class="size-3.5" /><Text>{option?.title}</Text></View>} align="end" fitContent />
          </SettingsFieldRow> : null}
          <SettingsCheckboxRow testID={part("enable")} checked={!form().disabled} onChange={(next: boolean) => setting({ disabled: !next })} label={t("settings.mcp.page.server.enable")} ariaLabel={t("settings.mcp.page.server.enableAria")} />
        </SettingsSection>
        <SettingsSection title={t("settings.mcp.page.connection.title")} description={t("settings.mcp.page.connection.description")} settingsItem="mcp.command" contentClass="gap-3">
          <SortableTabsStrip items={[
            { id: "local", label: t("settings.mcp.page.connection.kindCommand"), icon: <Icon name="terminal" class="size-3.5" /> },
            { id: "remote", label: t("settings.mcp.page.connection.kindLink"), icon: <Icon name="global" class="size-3.5" /> },
          ]} label={t("settings.mcp.page.connection.title")} closeLabel={(name) => name} activeId={form().type} onSelect={(id) => { if (id === "local" || id === "remote") setting({ type: id }); }} layoutMode="scrollable" intrinsicWidth variant="active-pill" pillSize="form" activePillButtonClass="px-3" class="h-8" />
          {remote() ? <Input testID={part("url")} value={form().url} onBlur={commit} placeholder={t("settings.mcp.page.connection.serverUrlPlaceholder")} inputClass="font-mono" onChange={(value) => {
            const text = value.trim();
            if (text && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && /\s/.test(text)) patch({ url: "", type: "local", command: parseShellCommand(text) });
            else patch({ url: value });
          }} /> : <CommandTextarea testID={part("command")} value={form().command} onChange={(command: string[]) => patch({ command })} onCommit={commit} preview={(count: number) => t("settings.mcp.page.connection.previewArgs", { count })}
            onDetectUrl={(url: string) => patch({ url, type: "remote", command: [] })} />}
          <Text class={`${MICRO} text-muted-foreground`}>{t(remote() ? "settings.mcp.page.connection.hintLink" : "settings.mcp.page.connection.hintCommand")}</Text>
        </SettingsSection>
        <SettingsSection title={t("settings.mcp.page.advanced.title")} settingsItem="mcp.advanced">
          <Collapsible open={advanced()} onOpenChange={advanced.set}>
            <CollapsibleTrigger testID={part("advanced")} class="group w-full flex-row items-center justify-between py-0.5"><View class="flex-row items-center gap-1.5"><Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-foreground">{t("settings.mcp.page.advanced.configure")}</Text>
              {advancedSummary() ? <Text class={`${MICRO} text-muted-foreground`}>{`(${advancedSummary()})`}</Text> : null}</View>
              <Icon name={advanced() ? "arrow-down-s" : "arrow-right-s"} class="size-4 text-muted-foreground transition-colors group-hover:text-foreground" /></CollapsibleTrigger>
            <CollapsibleContent class="gap-4 pt-2">
              <SettingsFieldRow label={t("settings.mcp.page.advanced.protocol")} info={t("settings.mcp.page.advanced.protocolHint")} alignEnd={false}>
                <Select label={t("settings.mcp.page.advanced.protocol")} value={form().protocol} options={(["legacy", "auto", "2026-07-28"] as const).map((id) => ({ value: id, title: t(PROTOCOL[id]) }))} onValueChange={(value) => {
                  const protocol = protocolOf(value); if (protocol) setting({ protocol });
                }} fitContent />
              </SettingsFieldRow>
              <View class="gap-2">
                {!remote() ? timeoutRow("timeoutStartup", t("settings.mcp.page.advanced.timeoutStartupMs"), t("settings.mcp.page.advanced.timeoutStartupHint"), "5000") : null}
                {timeoutRow("timeoutCatalog", t("settings.mcp.page.advanced.timeoutCatalogMs"), t("settings.mcp.page.advanced.timeoutCatalogHint"), "30000")}
                {timeoutRow("timeoutExecution", t("settings.mcp.page.advanced.timeoutExecutionMs"), t("settings.mcp.page.advanced.timeoutExecutionHint"), "30000")}
              </View>
              <McpAdvancedSharingFields mcpType={form().type} codemode={form().codemode} onCodemodeChange={(codemode: McpDraft["codemode"]) => patch({ codemode })}
                pool={form().pool ?? "default"} onPoolChange={(pool: McpDraft["pool"]) => patch({ pool })} cwd={form().cwd ?? ""} onCwdChange={(cwd: string) => patch({ cwd })} onCommit={commit} />
              {remote() ? <>
                <View><SettingsGroupTitle as="div" class="mb-2 flex-row items-baseline"><Text>{t("settings.mcp.page.advanced.requestHeaders")}</Text>{form().headers.length ? <Text class={`ms-1.5 ${MICRO} text-muted-foreground`}>{`(${form().headers.length})`}</Text> : null}</SettingsGroupTitle>
                  <ValueEditor header pairs={form().headers} change={(headers) => patch({ headers })} commit={commit} clipboard={clipboard} /></View>
                <View><SettingsGroupTitle class="mb-2">{t("settings.mcp.page.advanced.oauth")}</SettingsGroupTitle>
                  <View class="flex flex-col gap-2 @xl:flex-row @xl:items-center @xl:gap-8">
                    <View class="min-w-0 shrink-0 flex-row items-center gap-1 @xl:w-56"><Text class={`min-w-0 shrink ${SETTINGS_FIELD_LABEL_CLASS}`}>{t("settings.mcp.page.advanced.oauthMetadataUrl")}</Text>
                      <SettingsInfoHint>{t("settings.mcp.page.advanced.oauthMetadataUrlHint")}</SettingsInfoHint></View>
                    <View class="min-w-0 flex-1 gap-1"><Input testID={part("metadata-url")} value={form().oauthAuthServerMetadataUrl} label={t("settings.mcp.page.advanced.oauthMetadataUrl")} invalid={invalid() !== null}
                      placeholder={t("settings.mcp.page.advanced.oauthMetadataUrlPlaceholder")} onChange={(oauthAuthServerMetadataUrl) => patch({ oauthAuthServerMetadataUrl })} onBlur={commit} size="compact" class="w-full max-w-96" inputClass="font-mono" />
                      {invalid() ? <Text class={`${MICRO} text-status-error`}>{invalid()}</Text> : null}</View>
                  </View></View>
              </> : null}
            </CollapsibleContent>
          </Collapsible>
        </SettingsSection>
        {!remote() ? <SettingsSection title={t("settings.mcp.page.env.title")} description={t("settings.mcp.page.env.description")} settingsItem="mcp.environment"
          titleAccessory={hasEnvironment() ? <Text class={`${MICRO} text-muted-foreground`}>{`(${form().environment.length})`}</Text> : null}>
          {hasEnvironment() ? <ValueEditor header={false} pairs={form().environment} change={(environment) => patch({ environment })} commit={commit} clipboard={clipboard} />
            : <Button testID={part("add-env")} size="xs" variant="outline" class="self-start" onPress={() => patch({ environment: [{ key: "", value: "" }] })}><Icon name="add" class="size-4" /><Text>{t("settings.mcp.page.env.addEnvironmentVariable")}</Text></Button>}
        </SettingsSection> : null}
        <View class="flex-row items-center gap-2 border-t border-border/40 pb-8 pt-5">
          {fresh() ? <><Button testID={part("create")} size="xs" disabled={activity() === "create" || !form().name.trim()} onPress={() => void create()} label={t(activity() === "create" ? "settings.common.actions.saving" : "settings.common.actions.create")} />
            <Button size="xs" variant="ghost" disabled={activity() === "create"} onPress={back} label={t("settings.common.actions.cancel")} /></>
            : <Button testID={part("delete")} size="xs" variant="destructive" onPress={() => deleteOpen.set(true)} label={t("settings.common.actions.delete")} />}
        </View>
      </SettingsPageLayout>
      <Dialog open={importing()} onOpenChange={(open) => { if (!open) setImport(false); }}>
        <DialogContent class="max-w-[28rem]" accessibilityLabel={t("settings.mcp.page.importDialog.title")}><DialogHeader>
          <DialogTitle>{t("settings.mcp.page.importDialog.title")}</DialogTitle><DialogDescription>{t("settings.mcp.page.importDialog.description")}</DialogDescription>
        </DialogHeader><View class="gap-3" style={{ direction: "ltr" }}>
          <Textarea testID={part("import-json")} value={importText()} onChange={(text) => { importText.set(text); importError.set(null); }} accessibilityLabel={t("settings.mcp.page.importDialog.title")}
            rows={8} lineHeight={touchType() ? undefined : 18}
            placeholder={'{\n  "mcpServers": {\n    "postgres": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-postgres"]\n    }\n  }\n}'} class={`font-mono ${META}`} />
          {importError() ? <Text class={`${MICRO} text-status-error`}>{importError()}</Text> : null}
          <Button size="xs" variant="outline" class="self-start" onPress={() => void paste()}><Icon name="clipboard" class="size-4" /><Text>{t("settings.mcp.page.importDialog.pasteFromClipboard")}</Text></Button></View>
          <DialogFooter><Button variant="outline" onPress={() => setImport(false)} label={t("settings.common.actions.cancel")} />
            <Button testID={part("import-confirm")} disabled={!importText().trim()} onPress={importConfig} size="sm" label={t("settings.common.actions.import")} /></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleteOpen()} onOpenChange={(open) => { if (!open && activity() !== "delete") deleteOpen.set(false); }}>
        <DialogContent class="max-w-[28rem]" accessibilityLabel={deleteTitle()} accessibilityDescription={deleteDescription()}>
          <DialogHeader><DialogTitle>{deleteTitle()}</DialogTitle><DialogDescription>{deleteDescription()}</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onPress={() => deleteOpen.set(false)} disabled={activity() === "delete"} label={t("settings.common.actions.cancel")} />
            <Button testID={part("delete-confirm")} variant="destructive" size="sm" onPress={() => void remove()} disabled={activity() === "delete"} label={t(activity() === "delete" ? "settings.mcp.page.actions.deleting" : "settings.common.actions.delete")} /></DialogFooter>
        </DialogContent>
      </Dialog>
    </View>;
  };
  return () => shown() ? page() : props.grid ?? <McpGrid />;
}
