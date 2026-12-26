import { computed, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ClientAuthAPI, PendingPairingRecord, RemoteClientRecord } from "@/lib/api/types";
import type { DesktopHost } from "@/lib/desktopHosts";
import type { DesktopSshImportCandidate } from "@/lib/desktopSsh";
import { useUIStore } from "@/stores/useUIStore";
import type { PairingTransportOptions } from "@/components/sections/remote-instances/pairingTransport";

import { t } from "../lib/i18n";
import { select as selectStore } from "../state/bind";
import { Button } from "./button";
import { ConnectComputerDialog } from "./connect-computer-dialog";
import { ConnectedDevicesList } from "./connected-devices-list";
import type { ConnectedDevicesListProps } from "./connected-devices-list";
import { DesktopMachineConnectionDialog } from "./desktop-machine-connection-dialog";
import type { DesktopConnectionMethod } from "./desktop-machine-connection-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { liveProps } from "./live-props";
import { MachineAccessField, MachinesSection, ThisComputerSection } from "./machines-section";
import type { MachineAccessFieldProps, MachinesSectionProps, ThisComputerSectionProps } from "./machines-section";
import { RelayConflictNotice } from "./relay-conflict-notice";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsAddButton } from "./settings-add-button";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsChipGroup, SettingsGroupTitle, SettingsSection } from "./settings-section";
import { SettingsStackedPanels } from "./settings-stacked-panels";
import { SshInstanceEditor } from "./ssh-instance-editor";
import type { SshEditorData } from "./ssh-instance-editor";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type RemoteHostHeader = { id: string; name: string; value: string };
export type RemoteHostInput = { label: string; url: string; token: string; headers: RemoteHostHeader[] };
export type RemoteHostActions = {
  windows: (edit: (host: DesktopHost, relayOnly: boolean) => void, selectSsh: (id: string) => void) => MachinesSectionProps["windows"];
  rename: (host: DesktopHost) => Promise<void>;
  saveAddress: (input: RemoteHostInput, existing?: DesktopHost) => Promise<void>;
  importLink: (link: string) => Promise<boolean>;
};

export type { SshEditorData };

export type SshAccess = {
  importsLoading: boolean;
  candidates: readonly DesktopSshImportCandidate[];
  search: (query: string) => readonly DesktopSshImportCandidate[];
  useCandidate: (host: string, pattern: boolean) => void;
  saving: boolean;
  create: (command: string, nickname: string) => Promise<boolean>;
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
  onAllowAgents?: ConnectedDevicesListProps["onAllowAgents"];
  onCancelPending: (id: string) => void;
  networkAccessBlocked?: boolean;
  fallbackOrigin?: string;
  qrDataUrl?: (text: string) => Promise<string>;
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
    <If when={!props.relayOnly}>
      <Input testID={part("url")} value={props.input.url} onChange={(url) => props.change({ ...props.input, url })} onSubmit={props.submit} label={t("settings.remoteInstances.direct.field.urlPlaceholder")} placeholder={t("settings.remoteInstances.direct.field.urlPlaceholder")} disabled={props.busy} autoFocus />
      <View class="gap-1">
        <Input masked testID={part("token")} value={props.input.token} onChange={(token) => props.change({ ...props.input, token })} placeholder={t("settings.remoteInstances.direct.field.tokenPlaceholder")} disabled={props.busy} onSubmit={props.submit} />
        {props.note ? <Text class={`${MICRO} px-1 text-muted-foreground`}>{t("settings.remoteInstances.direct.note")}</Text> : null}
      </View>
      <View class="gap-2">
        <View class="flex-row items-center gap-1.5"><SettingsGroupTitle>{t("settings.remoteInstances.direct.headers.title")}</SettingsGroupTitle><SettingsInfoHint>{t("settings.remoteInstances.direct.headers.description")}</SettingsInfoHint></View>
        <Each of={props.input.headers} key={(header) => header.id}>{(header) => <View class="w-full flex-row gap-2">
          <Input testID={part(`header-${header().id}-name`)} class="flex-1" inputClass="font-mono text-xs" value={header().name} onChange={(name) => changeHeader(header().id, { name })} onSubmit={props.submit} placeholder={t("settings.remoteInstances.direct.headers.field.namePlaceholder")} disabled={props.busy} />
          <Input masked testID={part(`header-${header().id}-value`)} class="flex-1" inputClass="font-mono text-xs" value={header().value} onChange={(value) => changeHeader(header().id, { value })} onSubmit={props.submit} placeholder={t("settings.remoteInstances.direct.headers.field.valuePlaceholder")} disabled={props.busy} />
          <View testID={part(`header-${header().id}-remove`)} role="button" focusable disabled={props.busy} accessibilityLabel={t("settings.remoteInstances.direct.headers.removeAria")} onPress={() => props.change({ ...props.input, headers: props.input.headers.filter((row) => row.id !== header().id) })}
            class="size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-status-error-background hover:text-status-error focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"><Icon name="close" class="size-4" /></View>
        </View>}</Each>
        <View class="self-start"><Button testID={part("header-add")} size="xs" variant="ghost" class="font-normal" disabled={props.busy} onPress={() => {
          do nextId += 1; while (props.input.headers.some((row) => row.id === `new-${nextId}`));
          props.change({ ...props.input, headers: [...props.input.headers, { id: `new-${nextId}`, name: "", value: "" }] });
        }}><Icon name="add" class="size-4" /><Text>{t("settings.remoteInstances.direct.headers.actions.add")}</Text></Button></View>
      </View>
    </If>
  </View>;
}

export function RemoteInstancesPage(props: RemoteInstancesPageProps) {
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const add = signal<DesktopConnectionMethod | null>(null);
  const editing = signal<{ host: DesktopHost; relayOnly: boolean } | null>(null);
  const addInput = signal<RemoteHostInput>(emptyHost());
  const editInput = signal<RemoteHostInput>(emptyHost());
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
  const closeEdit = () => { editing.set(null); editInput.set(emptyHost()); };

  const edit = (host: DesktopHost, relayOnly: boolean) => {
    if (!props.isDesktopShell || !props.hosts) return;
    error.set(null);
    editing.set({ host, relayOnly });
    editInput.set({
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
  const run = async (work: () => Promise<boolean>, busy: typeof saving, done: () => void) => {
    if (saving() || importing()) return;
    const runtime = props.runtimeKey;
    busy.set(true);
    error.set(null);
    try {
      const finished = await work();
      if (finished && props.runtimeKey === runtime) done();
    } catch (failure) {
      if (props.runtimeKey === runtime) error.set(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (props.runtimeKey === runtime) busy.set(false);
    }
  };
  const addAddress = () => {
    const input = addInput();
    if (!input.url.trim()) return;
    void run(async () => {
      await props.hosts?.saveAddress(input);
      return true;
    }, saving, () => {
      closeAdd();
      addInput.set(emptyHost());
    });
  };
  const saveEdit = () => {
    const target = editing();
    if (!target) return;
    const input = editInput();
    void run(async () => {
      if (target.relayOnly) await props.hosts?.rename({ ...target.host, label: input.label.trim() || target.host.label });
      else await props.hosts?.saveAddress(input, target.host);
      return true;
    }, saving, closeEdit);
  };
  const importLink = () => {
    const value = link().trim();
    const access = props.hosts;
    if (!access || !value) return;
    void run(() => access.importLink(value), importing, () => { closeAdd(); link.set(""); });
  };
  const createSsh = async () => {
    const ssh = props.ssh;
    const command = sshCommand().trim();
    if (!ssh || !command || ssh.saving) return;
    const runtime = props.runtimeKey;
    if (!await ssh.create(command, sshName().trim()) || props.runtimeKey !== runtime) return;
    closeAdd();
    sshCommand.set("");
    sshName.set("");
  };
  effect(() => {
    void props.runtimeKey;
    closeAdd();
    closeEdit();
    addInput.set(emptyHost());
    link.set("");
    sshCommand.set("");
    sshName.set("");
    importing.set(false);
    saving.set(false);
    error.set(null);
  });

  const notice = () => error() ? <Text role="alert" class={`${META} text-status-error`}>{error()}</Text> : null;
  const candidates = computed(() => props.ssh?.search(sshQuery()) ?? []);
  const renderAdd = (method: DesktopConnectionMethod) => {
    if (method === "pairing") return <View class="gap-3">
      <Input testID={part("link")} value={link()} onChange={(value) => { link.set(value); error.set(null); }} onSubmit={importLink} placeholder={t("settings.remoteInstances.direct.import.placeholder")} disabled={saving() || importing()} autoFocus />
      {notice()}
      <Actions testID={part("import")} busy={saving() || importing()} disabled={!link().trim()} close={closeAdd} submit={importLink} title={t("settings.remoteInstances.direct.import.action")} />
    </View>;
    if (method === "address") return <View class="gap-3">
      <AddressFields testID={part("address")} input={addInput()} change={addInput.set} relayOnly={false} busy={saving()} submit={addAddress} note />
      <Actions testID={part("address")} busy={saving()} disabled={!addInput().url.trim()} close={closeAdd} submit={addAddress} title={t("settings.remoteInstances.direct.actions.add")} />
      {notice()}
    </View>;
    return <View class="gap-3">
      <SettingsChipGroup
        value={sshMode()}
        onChange={(value: "saved" | "manual") => sshMode.set(value)}
        accessibilityLabel={t("settings.remoteInstances.page.addDialog.sourceLabel")}
        options={[{ value: "saved", label: t("settings.remoteInstances.page.addDialog.tab.saved") }, { value: "manual", label: t("settings.remoteInstances.page.addDialog.tab.manual") }]}
      />
      <SettingsStackedPanels focusOnShow active={sshMode()} panels={[["saved", () => <View class="gap-2">
        <Input testID={part("ssh-search")} value={sshQuery()} onChange={sshQuery.set} placeholder={t("settings.remoteInstances.page.addDialog.searchPlaceholder")} autoFocus />
        <View class="h-56">{props.ssh?.importsLoading ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.import.loading")}</Text>
          : !props.ssh?.candidates.length ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.addDialog.emptySaved")}</Text>
            : candidates().length === 0 ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.addDialog.searchEmpty")}</Text>
              : <ScrollableOverlay outerClass="h-full"><Each of={candidates()} key={(candidate) => `${candidate.source}:${candidate.host}`}>{(candidate) => <View class="flex-row items-center justify-between gap-3 border-b border-surface-subtle py-2.5 last:border-b-0">
                <View class="min-w-0">
                  <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{candidate().host}{candidate().pattern ? ` ${t("settings.remoteInstances.page.import.patternSuffix")}` : ""}</Text>
                  <Text class={`${META} truncate text-muted-foreground`}>{candidate().sshCommand}</Text>
                </View>
                <Button testID={part(`use-${candidate().source}-${candidate().host}`)} size="xs" variant="outline" class="font-normal" onPress={() => { closeAdd(); props.ssh?.useCandidate(candidate().host, candidate().pattern); }}><Text>{t("settings.remoteInstances.page.addDialog.use")}</Text></Button>
              </View>}</Each></ScrollableOverlay>}</View>
      </View>], ["manual", () => <View class="gap-3">
        <Input testID={part("ssh-name")} value={sshName()} onChange={sshName.set} onSubmit={() => void createSsh()} placeholder={t("settings.remoteInstances.page.field.nicknamePlaceholder")} disabled={props.ssh?.saving} />
        <Input testID={part("ssh-command")} value={sshCommand()} onChange={sshCommand.set} onSubmit={() => void createSsh()} placeholder={t("settings.remoteInstances.page.field.sshCommandPlaceholder")} disabled={props.ssh?.saving} autoFocus />
        <Actions testID={part("ssh-create")} busy={props.ssh?.saving ?? false} disabled={!sshCommand().trim()} close={closeAdd} submit={() => void createSsh()} title={t("settings.common.actions.create")} />
      </View>]]} />
    </View>;
  };

  const patternDialog = () => (
    <If when={props.ssh?.pattern}>
      {(pattern) => (
        <Dialog open={Boolean(pattern().host)} onOpenChange={(open) => { if (!open) pattern().close(); }}>
          <DialogContent testID={part("pattern-dialog")} class="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("settings.remoteInstances.page.patternDialog.title")}</DialogTitle>
              <DialogDescription>{pattern().host ? t("settings.remoteInstances.page.patternDialog.descriptionWithHost", { host: pattern().host ?? "" }) : t("settings.remoteInstances.page.patternDialog.description")}</DialogDescription>
            </DialogHeader>
            <View class="gap-3">
              <Input testID={part("pattern-host")} value={pattern().destination} onChange={(value) => pattern().setDestination(value)} placeholder={t("settings.remoteInstances.page.patternDialog.destinationPlaceholder")} autoFocus onSubmit={() => { if (!pattern().creating) pattern().create(); }} />
              <Actions testID={part("pattern")} busy={pattern().creating} close={() => pattern().close()} submit={() => pattern().create()} title={t("settings.common.actions.create")} />
            </View>
          </DialogContent>
        </Dialog>
      )}
    </If>
  );

  const editor = computed(() => {
    const id = selected();
    return id && props.isDesktopShell ? props.ssh?.editorOf(id) ?? null : null;
  });
  const canManage = computed(() => props.isDesktopShell === true && props.hosts !== undefined);
  const windows = computed(() => (props.isDesktopShell ? props.hosts?.windows(edit, selectSsh) : undefined));
  const clientAuth = computed(() => props.devices?.auth);
  const canAdd = computed(() => canManage() || Boolean(props.remoteMachines));
  const openAdd = () => {
    error.set(null);
    if (canManage()) choose("pairing");
    else if (props.remoteMachines) webAdding.set(true);
  };

  const page = () => (
    <View testID={props.testID} class="h-full min-h-0 w-full">
      <SettingsPageLayout title={t("settings.page.remoteInstances.title")} namedBySidebar>
        <Each of={[props.runtimeKey ?? ""]} key={(runtimeKey) => runtimeKey}>
          {() => (
            <MachinesSection
              {...liveProps(() => props.machines ?? {})}
              windows={windows()}
              onAdd={openAdd}
              canAdd={canAdd()}
              onConnectPhone={props.devices ? () => props.devices?.openPairing(true) : undefined}
              webAdding={webAdding()}
              onWebAddingDone={() => webAdding.set(false)}
            />
          )}
        </Each>
        <If when={!add() && !editing()}>{notice()}</If>
        <ThisComputerSection {...liveProps(() => props.thisComputer ?? {})} />
        <If when={props.devices}>
          {(devices) => (
            <SettingsSection
              title={t("settings.machines.devices.title")}
              info={t("settings.remoteInstances.clientAuth.description")}
              settingsItem="remote-instances.client-auth"
              contentClass="gap-4"
              headerAction={(
                <SettingsAddButton
                  testID={part("pair")}
                  settingsItem={props.remoteMachines ? "machines.connect-computer" : "machines.connect-phone"}
                  label={t("settings.machines.devices.connectShort")}
                  onPress={() => devices().openPairing()}
                />
              )}
            >
              <MachineAccessField {...liveProps(() => devices().access)} />
              <RelayConflictNotice clientAuth={clientAuth() ?? devices().auth} />
              <ConnectedDevicesList
                clients={devices().clients}
                pending={devices().pending}
                loading={devices().loading}
                onRevoke={(client) => devices().onRevoke(client)}
                onAllowAgents={(hubs, allowed) => devices().onAllowAgents?.(hubs, allowed)}
                onCancelPending={(pairing) => devices().onCancelPending(pairing)}
              />
              <If when={devices().error}><Text class={`${META} text-status-error`}>{devices().error}</Text></If>
            </SettingsSection>
          )}
        </If>
        <If when={canManage()}>
          <DesktopMachineConnectionDialog testID={part("add-dialog")} method={add()} onClose={closeAdd} importing={importing()} saving={saving()} onSelect={choose}>{renderAdd}</DesktopMachineConnectionDialog>
          <Dialog open={editing() !== null} onOpenChange={(open) => { if (!open && !saving()) closeEdit(); }}>
            <DialogContent testID={part("edit-dialog")} class="sm:max-w-lg">
              <DialogHeader><DialogTitle>{t("desktopHostSwitcher.actions.edit")}</DialogTitle><DialogDescription>{t("settings.remoteInstances.direct.description")}</DialogDescription></DialogHeader>
              <View class="gap-3">
                <AddressFields testID={part("edit")} input={editInput()} change={editInput.set} relayOnly={editing()?.relayOnly ?? false} busy={saving()} submit={saveEdit} />
                <Actions testID={part("edit")} close={closeEdit} submit={saveEdit} busy={saving()} title={t("settings.common.actions.saveChanges")} />
                {notice()}
              </View>
            </DialogContent>
          </Dialog>
        </If>
        <If when={clientAuth()}>
          {(auth) => (
            <If when={props.devices?.pairing}>
              {(pairing) => (
                <ConnectComputerDialog
                  testID={part("pairing")}
                  clientAuth={auth()}
                  remoteMachines={props.remoteMachines}
                  networkAccessBlocked={props.devices?.networkAccessBlocked}
                  fallbackOrigin={props.devices?.fallbackOrigin}
                  qrDataUrl={props.devices?.qrDataUrl}
                  options={pairing().options}
                  startWithPhone={pairing().startWithPhone}
                  onClose={() => pairing().onClose()}
                  onCreated={(pairingId) => pairing().onCreated(pairingId)}
                />
              )}
            </If>
          )}
        </If>
        {patternDialog()}
        {props.confirmHeaders}
      </SettingsPageLayout>
    </View>
  );

  return (
    <If when={editor()} else={page()}>
      {(model) => <><SshInstanceEditor testID={part("ssh-editor")} model={model()} close={() => selectSsh(null)} confirmation={props.ssh?.confirmation} />{patternDialog()}</>}
    </If>
  );
}
