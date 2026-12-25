import { effect, signal, Text, View } from "nsh";
import { Input as NativeInput } from "nsh/base";
import type { JSX } from "nsh";

import type { ClientAuthAPI, PendingPairingRecord, RemoteClientRecord } from "@/lib/api/types";
import type { DesktopHost } from "@/lib/desktopHosts";
import type { DesktopSshImportCandidate } from "@/lib/desktopSsh";
import { useUIStore } from "@/stores/useUIStore";
import type { PairingTransportOptions } from "@/components/sections/remote-instances/pairingTransport";

import { t } from "../lib/i18n";
import { select as selectStore } from "../state/bind";
import { Button } from "./button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { ConnectComputerDialog } from "./connect-computer-dialog";
import { ConnectedDevicesList } from "./connected-devices-list";
import { DesktopMachineConnectionDialog } from "./desktop-machine-connection-dialog";
import type { DesktopConnectionMethod } from "./desktop-machine-connection-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogTextField } from "./dialog/focus-scope";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { liveProps } from "./live-props";
import { MachineAccessField, MachinesSection, ThisComputerSection } from "./machines-section";
import type { MachineAccessFieldProps, MachinesSectionProps, ThisComputerSectionProps } from "./machines-section";
import { NumberInput } from "./number-input/number-input";
import { RelayConflictNotice } from "./relay-conflict-notice";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsPageLayout } from "./settings-page-layout";
import { SETTINGS_SECTION_TITLE_CLASS, SettingsChipGroup, SettingsGroupTitle, SettingsSection } from "./settings-section";
import { SettingsStackedPanels } from "./settings-stacked-panels";
import { Switch } from "./switch";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type RemoteHostHeader = { id: string; name: string; value: string };
export type RemoteHostInput = { label: string; url: string; token: string; headers: RemoteHostHeader[] };
export type RemoteHostActions = {
  windows: (edit: (host: DesktopHost, relayOnly: boolean) => void, selectSsh: (id: string) => void) => MachinesSectionProps["windows"];
  rename: (host: DesktopHost) => Promise<void>;
  saveAddress: (input: RemoteHostInput, existing?: DesktopHost) => Promise<void>;
  importLink: (link: string) => Promise<void>;
};

type SshItem = { id: string; label: string; hint?: string; disabled?: boolean } & (
  | { kind: "text"; value: string; placeholder?: string; masked?: boolean; set: (value: string) => void }
  | { kind: "number"; value?: number; min: number; max: number; emptyLabel?: string; set: (value: number) => void; clear?: () => void }
  | { kind: "select"; value: string; choices: SelectOption[]; set: (value: string) => void }
  | { kind: "switch"; value: boolean; set: (value: boolean) => void }
  | { kind: "action"; press: () => void }
);
export type SshGroup = { id: string; title: string; info?: string; fields: readonly SshItem[]; note?: string; warning?: string };
export type SshEditorData = {
  title: string;
  state: string;
  phase?: string;
  tone: "idle" | "success" | "error" | "warning";
  reconnectLabel?: string;
  localUrl?: string;
  primaryLabel: string;
  primaryDisabled: boolean;
  canDisconnect: boolean;
  onPrimary: () => void;
  retryLabel: string;
  retryDisabled: boolean;
  onRetry: () => void;
  error?: { detail: string; hint?: string; remedy?: { label: string; press: () => void } };
  onRemove: () => void;
  summary: SshGroup;
  advanced: readonly SshGroup[];
  forwards?: readonly SshGroup[];
  onAddForward?: () => void;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
  saveError?: string;
  copyLocalUrl?: () => void;
  openLocalUrl?: () => void;
  logs?: { open: boolean; loading: boolean; error?: string; lines: readonly string[]; onOpen: (open: boolean) => void; copy: () => void; clear: () => void };
};

type SshAccess = {
  importsLoading: boolean;
  candidates: readonly DesktopSshImportCandidate[];
  search: (query: string) => readonly DesktopSshImportCandidate[];
  useCandidate: (host: string, pattern: boolean) => void;
  create: (command: string, nickname: string) => Promise<void>;
  editorOf: (id: string) => SshEditorData | null;
  confirmation?: JSX.Element;
  pattern?: { host: string | null; destination: string; creating: boolean; setDestination: (value: string) => void; create: () => void; close: () => void };
};

type Devices = {
  auth: ClientAuthAPI;
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  loading: boolean;
  error?: string;
  onRevoke: (client: RemoteClientRecord) => void;
  onCancelPending: (id: string) => void;
  access: MachineAccessFieldProps;
  openPairing: (startWithPhone?: boolean) => void;
  pairing?: { options: PairingTransportOptions | null; startWithPhone: boolean; onClose: () => void; onCreated: (id: string) => void };
};

export type RemoteInstancesPageProps = {
  runtimeKey?: string;
  isDesktopShell?: boolean;
  remoteMachines?: boolean;
  hosts?: RemoteHostActions;
  ssh?: SshAccess;
  devices?: Devices;
  machines?: Partial<MachinesSectionProps>;
  thisComputer?: ThisComputerSectionProps;
  confirmHeaders?: JSX.Element;
  testID?: string;
};

const emptyHost = (): RemoteHostInput => ({ label: "", url: "", token: "", headers: [] });
const isFailure = (error: Error | null, fallback: string) => error?.message || fallback;

function SecretField(props: { value: string; onChange: (value: string) => void; placeholder?: string; label?: string; disabled?: boolean; testID?: string; onSubmit?: () => void }) {
  const registerField = dialogTextField();
  return <NativeInput ref={(node) => registerField({ focus: () => node.focus(), measure: () => node.measure(), available: () => props.disabled !== true })} testID={props.testID} value={props.value} masked autoCorrect={false} autoCapitalize="none" accessibilityLabel={props.label ?? props.placeholder} placeholder={props.placeholder} disabled={props.disabled} onChange={(event) => props.onChange(event.value)} onSubmit={props.onSubmit} submitBehavior="submit" class="h-8 min-w-0 flex-1 rounded-[7px] border border-choice-border bg-background px-2.5 text-foreground" />;
}

function Actions(props: { close: () => void; submit: () => void; disabled?: boolean; busy: boolean; title: string; testID?: string }) {
  return <View class="flex-row justify-end gap-2">
    <Button testID={props.testID ? `${props.testID}-cancel` : undefined} size="xs" variant="outline" class="font-normal" disabled={props.busy} onPress={props.close}><Text>{t("settings.common.actions.cancel")}</Text></Button>
    <Button testID={props.testID ? `${props.testID}-save` : undefined} size="xs" class="font-normal" disabled={props.busy || props.disabled} onPress={props.submit}><Text>{props.title}</Text></Button>
  </View>;
}

function AddressFields(props: { input: RemoteHostInput; change: (value: RemoteHostInput) => void; relayOnly: boolean; busy: boolean; submit: () => void; testID?: string; note?: boolean }) {
  let nextId = 0;
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const changeHeader = (id: string, change: Partial<RemoteHostHeader>) => props.change({ ...props.input, headers: props.input.headers.map((row) => row.id === id ? { ...row, ...change } : row) });
  return <View class="gap-3">
    <Input testID={part("label")} value={props.input.label} onChange={(label) => props.change({ ...props.input, label })} onSubmit={props.submit} label={t("settings.remoteInstances.direct.field.labelPlaceholder")} placeholder={t("settings.remoteInstances.direct.field.labelPlaceholder")} disabled={props.busy} autoFocus={props.relayOnly} />
    {props.relayOnly ? null : <>
      <Input testID={part("url")} value={props.input.url} onChange={(url) => props.change({ ...props.input, url })} onSubmit={props.submit} label={t("settings.remoteInstances.direct.field.urlPlaceholder")} placeholder={t("settings.remoteInstances.direct.field.urlPlaceholder")} disabled={props.busy} autoFocus />
      <View class="gap-1">
        <SecretField testID={part("token")} value={props.input.token} onChange={(token) => props.change({ ...props.input, token })} placeholder={t("settings.remoteInstances.direct.field.tokenPlaceholder")} disabled={props.busy} onSubmit={props.submit} />
        {props.note ? <Text class={`${MICRO} px-1 text-muted-foreground`}>{t("settings.remoteInstances.direct.note")}</Text> : null}
      </View>
      <View class="gap-2">
        <View class="flex-row items-center gap-1.5"><SettingsGroupTitle>{t("settings.remoteInstances.direct.headers.title")}</SettingsGroupTitle><SettingsInfoHint>{t("settings.remoteInstances.direct.headers.description")}</SettingsInfoHint></View>
        {props.input.headers.map((header) => <View class="w-full flex-row gap-2">
          <Input testID={part(`header-${header.id}-name`)} class="flex-1" inputClass="font-mono text-xs" value={header.name} onChange={(name) => changeHeader(header.id, { name })} onSubmit={props.submit} placeholder={t("settings.remoteInstances.direct.headers.field.namePlaceholder")} disabled={props.busy} />
          <SecretField testID={part(`header-${header.id}-value`)} value={header.value} onChange={(value) => changeHeader(header.id, { value })} onSubmit={props.submit} placeholder={t("settings.remoteInstances.direct.headers.field.valuePlaceholder")} disabled={props.busy} />
          <View testID={part(`header-${header.id}-remove`)} role="button" focusable disabled={props.busy} accessibilityLabel={t("settings.remoteInstances.direct.headers.removeAria")} onPress={() => props.change({ ...props.input, headers: props.input.headers.filter((row) => row.id !== header.id) })}
            class="size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-status-error-background hover:text-status-error focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"><Icon name="close" class="size-4" /></View>
        </View>)}
        <View class="self-start"><Button testID={part("header-add")} size="xs" variant="ghost" class="font-normal" disabled={props.busy} onPress={() => {
          nextId += 1;
          props.change({ ...props.input, headers: [...props.input.headers, { id: `new-${nextId}`, name: "", value: "" }] });
        }}><Icon name="add" class="size-4" /><Text>{t("settings.remoteInstances.direct.headers.actions.add")}</Text></Button></View>
      </View>
    </>}
  </View>;
}

function SshSettingsGroup(props: { group: SshGroup; testID?: string }) {
  return <SettingsSection title={props.group.title} info={props.group.info} contentClass="gap-3">
    {props.group.fields.map((field) => {
      const id = props.testID ? `${props.testID}-${field.id}` : undefined;
      let control: JSX.Element;
      switch (field.kind) {
        case "text":
          control = field.masked ? <SecretField testID={id} label={field.label} value={field.value} placeholder={field.placeholder} disabled={field.disabled} onChange={field.set} />
            : <Input testID={id} size="compact" label={field.label} value={field.value} placeholder={field.placeholder} disabled={field.disabled} onChange={field.set} />;
          break;
        case "number":
          control = <NumberInput testID={id} label={field.label} value={field.value} min={field.min} max={field.max} step={1} emptyLabel={field.emptyLabel} onClear={field.clear} disabled={field.disabled} onValueChange={field.set} />;
          break;
        case "select":
          control = <Select testID={id} label={field.label} value={field.value} options={field.choices} disabled={field.disabled} onValueChange={field.set} />;
          break;
        case "switch":
          control = <Switch testID={id} label={field.label} checked={field.value} disabled={field.disabled} onChange={field.set} />;
          break;
        case "action":
          return <View class="self-start"><Button testID={id} size="xs" variant="outline" disabled={field.disabled} onPress={field.press}><Text>{field.label}</Text></Button></View>;
      }
      return <View class="flex-col gap-1.5 py-1.5 md:flex-row md:items-center md:gap-8">
        <View class="w-56 shrink-0 flex-row items-center gap-1">
          <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{field.label}</Text>
          {field.hint ? <SettingsInfoHint>{field.hint}</SettingsInfoHint> : null}
        </View>
        <View class="min-w-0 md:flex-1">{control}</View>
      </View>;
    })}
    {props.group.note ? <Text class={`${MICRO} text-muted-foreground`}>{props.group.note}</Text> : null}
    {props.group.warning ? <Text class={`${MICRO} text-status-warning`}>{props.group.warning}</Text> : null}
  </SettingsSection>;
}

const DOT = { idle: "bg-muted-foreground/40", warning: "bg-status-warning", success: "bg-status-success", error: "bg-status-error" };

function SshEditor(props: { model: SshEditorData; close: () => void; testID?: string; confirmation?: JSX.Element }) {
  const expanded = signal(false);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) props.close(); }}>
      <DialogContent testID={props.testID} accessibilityLabel={props.model.title} class="sm:max-w-4xl max-h-[90%]">
        <ScrollableOverlay outerClass="min-h-0" disableHorizontal>
          <View class="gap-6">
            <View class="gap-1 px-1">
              <DialogTitle>{props.model.title}</DialogTitle>
              <View class={`flex-row flex-wrap items-center gap-2 ${META} text-muted-foreground`}>
                <View class={`size-1.5 shrink-0 rounded-full ${DOT[props.model.tone]}`} />
                <Text class="text-foreground">{props.model.state}</Text>
                {props.model.phase ? <Text>{props.model.phase}</Text> : null}
                {props.model.localUrl ? <Text class="font-mono text-foreground/80">{props.model.localUrl}</Text> : null}
                {props.model.reconnectLabel ? <Text>{props.model.reconnectLabel}</Text> : null}
              </View>
            </View>
            <SettingsSection title={t("settings.remoteInstances.page.section.actions")} info={t("settings.remoteInstances.page.section.actionsDescription")} contentClass="gap-3">
              <View class="flex-row flex-wrap items-center gap-2">
                <Button testID={part("connect")} size="xs" variant={props.model.canDisconnect ? "outline" : "default"} class="font-normal" disabled={props.model.primaryDisabled} onPress={props.model.onPrimary}><Icon name={props.model.canDisconnect ? "stop" : "plug-2"} class="size-4" /><Text>{props.model.primaryLabel}</Text></Button>
                <Button testID={part("retry")} size="xs" variant="ghost" class="font-normal text-foreground/80 hover:bg-transparent hover:text-foreground" disabled={props.model.retryDisabled} onPress={props.model.onRetry}><Icon name="refresh" class="size-4" /><Text>{props.model.retryLabel}</Text></Button>
                {props.model.logs ? <Button testID={part("logs")} size="xs" variant="ghost" class="font-normal text-foreground/80 hover:bg-transparent hover:text-foreground" onPress={() => props.model.logs?.onOpen(true)}><Icon name="terminal-window" class="size-4" /><Text>{t("settings.remoteInstances.page.actions.logs")}</Text></Button> : null}
                <Button testID={part("remove")} size="xs" variant="ghost" class="font-normal text-status-error/80 hover:bg-transparent hover:text-status-error" onPress={props.model.onRemove}><Icon name="delete-bin" class="size-4" /><Text>{t("settings.remoteInstances.sidebar.actions.remove")}</Text></Button>
              </View>
              {props.model.error ? <View class="gap-2 rounded-md bg-status-error-background p-3">
                <Text class={`${META} text-status-error`}>{props.model.error.detail}</Text>
                {props.model.error.hint ? <Text class={`${MICRO} text-muted-foreground`}>{props.model.error.hint}</Text> : null}
                {props.model.error.remedy ? <Button testID={part("remedy")} variant="outline" size="xs" class="font-normal" onPress={props.model.error.remedy.press}><Text>{props.model.error.remedy.label}</Text></Button> : null}
              </View> : null}
              {props.model.localUrl ? <View class="flex-row flex-wrap items-center gap-2"><Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.status.currentLocalUrl")}</Text><Text class={`${META} font-mono text-foreground/90`} style={{ direction: "ltr" }}>{props.model.localUrl}</Text></View> : null}
            </SettingsSection>
            <SshSettingsGroup group={props.model.summary} testID={part(props.model.summary.id)} />
            <Collapsible open={expanded()} onOpenChange={expanded.set}>
              <CollapsibleTrigger testID={part("advanced")} class="mt-6 w-auto justify-start gap-1.5"><Text class={SETTINGS_SECTION_TITLE_CLASS}>{t("settings.remoteInstances.page.section.advanced")}</Text><Icon name={expanded() ? "arrow-up-s" : "arrow-down-s"} class="size-4 text-muted-foreground" /></CollapsibleTrigger>
              <CollapsibleContent class="gap-4">
                <Text class={`${MICRO} px-2 pb-2 text-muted-foreground`}>{t("settings.remoteInstances.page.section.advancedHint")}</Text>
                {props.model.advanced.map((group) => <SshSettingsGroup group={group} testID={part(group.id)} />)}
                {props.model.forwards || props.model.onAddForward ? <SettingsSection title={t("settings.remoteInstances.page.section.portForwards")} info={t("settings.remoteInstances.page.section.portForwardsDescription")} contentClass="gap-3">
                  {props.model.forwards?.map((group) => <Collapsible>
                    <CollapsibleTrigger testID={part(`forward-${group.id}`)} label={group.title} />
                    <CollapsibleContent><SshSettingsGroup group={group} testID={part(group.id)} /></CollapsibleContent>
                  </Collapsible>)}
                  {props.model.onAddForward ? <Button testID={part("add-forward")} size="xs" variant="outline" onPress={props.model.onAddForward}><Icon name="add" /><Text>{t("settings.remoteInstances.page.actions.addForward")}</Text></Button> : null}
                </SettingsSection> : null}
              </CollapsibleContent>
            </Collapsible>
            <View class="mt-8 flex-row flex-wrap items-center gap-2 border-t border-interactive-border pt-3">
              <Button testID={part("save")} size="xs" disabled={!props.model.dirty || props.model.saving} onPress={props.model.onSave}><Text>{t("settings.common.actions.saveChanges")}</Text></Button>
              {props.model.localUrl ? <>
                <Button testID={part("copy-url")} size="xs" variant="outline" onPress={props.model.copyLocalUrl}><Text>{t("settings.remoteInstances.page.actions.copyLocalUrl")}</Text></Button>
                <Button testID={part("open-url")} size="xs" variant="outline" onPress={props.model.openLocalUrl}><Text>{t("settings.remoteInstances.page.actions.open")}</Text></Button>
              </> : null}
              {props.model.saveError ? <Text class={`${META} ms-auto text-status-error`}>{props.model.saveError}</Text> : null}
            </View>
          </View>
        </ScrollableOverlay>
        {props.confirmation}
        {props.model.logs ? <Logs model={props.model.logs} title={props.model.title} testID={part("log-dialog")} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Logs(props: { model: NonNullable<SshEditorData["logs"]>; title: string; testID?: string }) {
  return <Dialog open={props.model.open} onOpenChange={props.model.onOpen}>
    <DialogContent testID={props.testID} class="sm:max-w-2xl">
      <DialogHeader><DialogTitle>{t("settings.remoteInstances.page.logsDialog.title")}</DialogTitle><DialogDescription>{props.title}</DialogDescription></DialogHeader>
      <View class="flex-row justify-end gap-2">
        <Button size="xs" variant="outline" disabled={props.model.loading || !props.model.lines.join("\n").trim()} onPress={props.model.copy}><Text>{t("settings.common.actions.copyAll")}</Text></Button>
        <Button size="xs" variant="outline" disabled={props.model.loading} onPress={props.model.clear}><Text>{t("settings.common.actions.clear")}</Text></Button>
      </View>
      {props.model.loading ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.logsDialog.loading")}</Text>
        : props.model.error ? <Text class={`${META} text-status-error`}>{props.model.error}</Text>
          : <ScrollableOverlay outerClass="max-h-[55%] bg-tile-inset rounded-md" class="p-3" disableHorizontal><Text class={`${MICRO} whitespace-pre-wrap text-foreground`}>{props.model.lines.join("\n") || t("settings.remoteInstances.page.logsDialog.empty")}</Text></ScrollableOverlay>}
    </DialogContent>
  </Dialog>;
}

export function RemoteInstancesPage(props: RemoteInstancesPageProps) {
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const add = signal<DesktopConnectionMethod | null>(null);
  const editing = signal<{ host: DesktopHost; relayOnly: boolean } | null>(null);
  const hostInput = signal<RemoteHostInput>(emptyHost());
  const importing = signal(false);
  const saving = signal(false);
  const error = signal<string | null>(null);
  const webAdding = signal(false);
  const link = signal("");
  const sshMode = signal<"saved" | "manual">("manual");
  const sshName = signal("");
  const sshCommand = signal("");
  const sshQuery = signal("");
  const selectSsh = (id: string | null) => useUIStore.getState().setSettingsRemoteInstancesSelectedId(id);
  const selected = selectStore(useUIStore, (state) => state.settingsRemoteInstancesSelectedId);
  const closeAdd = () => add.set(null);
  const closeEdit = () => { editing.set(null); hostInput.set(emptyHost()); };

  const edit = (host: DesktopHost, relayOnly: boolean) => {
    if (!props.isDesktopShell || !props.hosts) return;
    error.set(null);
    editing.set({ host, relayOnly });
    hostInput.set({
      label: host.label,
      url: relayOnly ? "" : host.apiUrl || host.url,
      token: relayOnly ? "" : host.clientToken ?? "",
      headers: relayOnly ? [] : Object.entries(host.requestHeaders ?? {}).map(([name, value], index) => ({ id: `existing-${index}`, name, value })),
    });
  };

  const choose = (method: DesktopConnectionMethod) => {
    error.set(null);
    if (method === "ssh") {
      sshQuery.set("");
      sshMode.set(props.ssh?.candidates.length ? "saved" : "manual");
    }
    add.set(method);
  };
  const run = async (work: () => Promise<void>, busy: typeof saving, done: () => void, fallback: string) => {
    if (saving() || importing()) return;
    const runtime = props.runtimeKey;
    busy.set(true);
    error.set(null);
    try {
      await work();
      if (props.runtimeKey === runtime) done();
    } catch (failure) {
      if (props.runtimeKey === runtime) error.set(isFailure(failure instanceof Error ? failure : null, fallback));
    } finally {
      if (props.runtimeKey === runtime) busy.set(false);
    }
  };
  const saveAddress = () => {
    const host = editing();
    const access = props.hosts;
    if (!access) return;
    const input = hostInput();
    if (!host?.relayOnly && !input.url.trim()) return;
    void run(() => host?.relayOnly ? access.rename({ ...host.host, label: input.label.trim() || host.host.label }) : access.saveAddress(input, host?.host), saving, () => {
      closeAdd();
      closeEdit();
    }, t("settings.remoteInstances.direct.error.invalidConnectLink"));
  };
  const importLink = () => {
    const value = link().trim();
    const access = props.hosts;
    if (!access || !value) return;
    void run(() => access.importLink(value), importing, () => { closeAdd(); link.set(""); }, t("mobile.connect.error.unreachable"));
  };
  const createSsh = () => {
    const ssh = props.ssh;
    const command = sshCommand().trim();
    if (!ssh || !command) return;
    void run(() => ssh.create(command, sshName().trim()), saving, () => { closeAdd(); sshCommand.set(""); sshName.set(""); }, t("settings.remoteInstances.sidebar.toast.createFailed"));
  };
  effect(() => {
    void props.runtimeKey;
    closeAdd();
    closeEdit();
    link.set("");
    sshCommand.set("");
    sshName.set("");
    importing.set(false);
    saving.set(false);
    error.set(null);
  });

  const notice = () => error() ? <Text role="alert" class={`${META} text-status-error`}>{error()}</Text> : null;
  const renderAdd = (method: DesktopConnectionMethod) => {
    if (method === "pairing") return <View class="gap-3">
      <Input testID={part("link")} value={link()} onChange={(value) => { link.set(value); error.set(null); }} onSubmit={importLink} placeholder={t("settings.remoteInstances.direct.import.placeholder")} disabled={saving() || importing()} autoFocus />
      {notice()}
      <Actions testID={part("import")} busy={saving() || importing()} disabled={!link().trim()} close={closeAdd} submit={importLink} title={t("settings.remoteInstances.direct.import.action")} />
    </View>;
    if (method === "address") return <View class="gap-3">
      <AddressFields testID={part("address")} input={hostInput()} change={hostInput.set} relayOnly={false} busy={saving()} submit={saveAddress} note />
      <Actions testID={part("address")} busy={saving()} disabled={!hostInput().url.trim()} close={closeAdd} submit={saveAddress} title={t("settings.remoteInstances.direct.actions.add")} />
      {notice()}
    </View>;
    const candidates = props.ssh?.search(sshQuery()) ?? [];
    return <View class="gap-3">
      <SettingsChipGroup
        value={sshMode()}
        onChange={(value: "saved" | "manual") => sshMode.set(value)}
        accessibilityLabel={t("settings.remoteInstances.page.addDialog.sourceLabel")}
        options={[{ value: "saved", label: t("settings.remoteInstances.page.addDialog.tab.saved") }, { value: "manual", label: t("settings.remoteInstances.page.addDialog.tab.manual") }]}
      />
      <SettingsStackedPanels focusOnShow active={sshMode()} panels={[["saved", <View class="gap-2">
        <Input testID={part("ssh-search")} value={sshQuery()} onChange={sshQuery.set} placeholder={t("settings.remoteInstances.page.addDialog.searchPlaceholder")} autoFocus />
        <View class="h-56">{props.ssh?.importsLoading ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.import.loading")}</Text>
          : !props.ssh?.candidates.length ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.addDialog.emptySaved")}</Text>
            : candidates.length === 0 ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.addDialog.searchEmpty")}</Text>
              : <ScrollableOverlay outerClass="h-full">{candidates.map((candidate) => <View class="flex-row items-center justify-between gap-3 border-b border-surface-subtle py-2.5">
                <View class="min-w-0">
                  <Text class="truncate font-medium text-foreground">{candidate.host}{candidate.pattern ? ` ${t("settings.remoteInstances.page.import.patternSuffix")}` : ""}</Text>
                  <Text class={`${META} truncate text-muted-foreground`}>{candidate.sshCommand}</Text>
                </View>
                <Button testID={part(`use-${candidate.source}-${candidate.host}`)} size="xs" variant="outline" onPress={() => props.ssh?.useCandidate(candidate.host, candidate.pattern)}><Text>{t("settings.remoteInstances.page.addDialog.use")}</Text></Button>
              </View>)}</ScrollableOverlay>}</View>
      </View>], ["manual", <View class="gap-3">
        <Input testID={part("ssh-name")} value={sshName()} onChange={sshName.set} onSubmit={createSsh} placeholder={t("settings.remoteInstances.page.field.nicknamePlaceholder")} disabled={saving()} />
        <Input testID={part("ssh-command")} value={sshCommand()} onChange={sshCommand.set} onSubmit={createSsh} placeholder={t("settings.remoteInstances.page.field.sshCommandPlaceholder")} disabled={saving()} autoFocus />
        <Actions testID={part("ssh-create")} busy={saving()} disabled={!sshCommand().trim()} close={closeAdd} submit={createSsh} title={t("settings.common.actions.create")} />
        {notice()}
      </View>]]} />
    </View>;
  };

  const patternDialog = () => {
    const pattern = props.ssh?.pattern;
    if (!pattern) return null;
    return <Dialog open={Boolean(pattern.host)} onOpenChange={(open) => { if (!open) pattern.close(); }}>
      <DialogContent testID={part("pattern-dialog")} class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.remoteInstances.page.patternDialog.title")}</DialogTitle>
          <DialogDescription>{pattern.host ? t("settings.remoteInstances.page.patternDialog.descriptionWithHost", { host: pattern.host }) : t("settings.remoteInstances.page.patternDialog.description")}</DialogDescription>
        </DialogHeader>
        <View class="gap-3">
          <Input testID={part("pattern-host")} value={pattern.destination} onChange={pattern.setDestination} placeholder={t("settings.remoteInstances.page.patternDialog.destinationPlaceholder")} autoFocus onSubmit={() => { if (!pattern.creating) pattern.create(); }} />
          <Actions testID={part("pattern")} busy={pattern.creating} close={pattern.close} submit={pattern.create} title={t("settings.common.actions.create")} />
        </View>
      </DialogContent>
    </Dialog>;
  };

  const editor = () => {
    const id = selected();
    return id && props.isDesktopShell ? props.ssh?.editorOf(id) : null;
  };
  const canManage = () => props.isDesktopShell === true && props.hosts !== undefined;
  const openAdd = () => {
    error.set(null);
    hostInput.set(emptyHost());
    if (canManage()) choose("pairing");
    else if (props.remoteMachines) webAdding.set(true);
  };

  return (
    <>
      <If when={editor()}>{(model) => <>
        <SshEditor testID={part("ssh-editor")} model={model()} close={() => selectSsh(null)} confirmation={props.ssh?.confirmation} />
        {patternDialog()}
      </>}</If>
      <If when={!editor()}>
        <View testID={props.testID} class="h-full min-h-0 w-full">
          <SettingsPageLayout title={t("settings.page.remoteInstances.title")} namedBySidebar>
            <MachinesSection
              {...liveProps(() => props.machines ?? {})}
              windows={props.isDesktopShell ? props.hosts?.windows(edit, selectSsh) : undefined}
              onAdd={openAdd}
              canAdd={Boolean(canManage() || props.remoteMachines)}
              onConnectPhone={props.devices ? () => props.devices?.openPairing(true) : undefined}
              webAdding={webAdding()}
              onWebAddingDone={() => webAdding.set(false)}
            />
            {!add() && !editing() ? notice() : null}
            <ThisComputerSection {...liveProps(() => props.thisComputer ?? {})} />
            <If when={props.devices}>{(devices) => (
              <SettingsSection
                title={t("settings.machines.devices.title")}
                info={t("settings.remoteInstances.clientAuth.description")}
                settingsItem="remote-instances.client-auth"
                contentClass="gap-4"
                headerAction={<Button testID={part("pair")} variant="outline" size="sm" onPress={() => devices().openPairing()}><Icon name="add" /><Text>{t("settings.machines.devices.connectShort")}</Text></Button>}
              >
                <MachineAccessField {...liveProps(() => devices().access)} />
                <RelayConflictNotice clientAuth={devices().auth} />
                <ConnectedDevicesList clients={devices().clients} pending={devices().pending} loading={devices().loading} onRevoke={(client) => devices().onRevoke(client)} onCancelPending={(id) => devices().onCancelPending(id)} />
                {devices().error ? <Text class={`${META} text-status-error`}>{devices().error}</Text> : null}
              </SettingsSection>
            )}</If>
            <If when={canManage()}>
              <DesktopMachineConnectionDialog testID={part("add-dialog")} method={add()} onClose={closeAdd} importing={importing()} saving={saving()} onSelect={choose}>{renderAdd}</DesktopMachineConnectionDialog>
              <Dialog open={editing() !== null} onOpenChange={(open) => { if (!open && !saving()) closeEdit(); }}>
                <DialogContent testID={part("edit-dialog")} class="sm:max-w-lg">
                  <DialogHeader><DialogTitle>{t("desktopHostSwitcher.actions.edit")}</DialogTitle><DialogDescription>{t("settings.remoteInstances.direct.description")}</DialogDescription></DialogHeader>
                  <View class="gap-3">
                    <AddressFields testID={part("edit")} input={hostInput()} change={hostInput.set} relayOnly={editing()?.relayOnly ?? false} busy={saving()} submit={saveAddress} />
                    <Actions testID={part("edit")} close={closeEdit} submit={saveAddress} busy={saving()} title={t("settings.common.actions.saveChanges")} />
                    {notice()}
                  </View>
                </DialogContent>
              </Dialog>
            </If>
            <If when={props.devices?.pairing}>{(pairing) => (
              <If when={props.devices?.auth}>{(auth) => <ConnectComputerDialog clientAuth={auth()} {...liveProps(pairing)} />}</If>
            )}</If>
            {patternDialog()}
            {props.confirmHeaders}
          </SettingsPageLayout>
        </View>
      </If>
    </>
  );
}
