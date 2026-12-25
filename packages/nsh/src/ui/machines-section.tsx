import { computed, signal, Text, View } from "nsh";

import { joinMachineRows } from "@/components/sections/machines/machine-rows";
import type { DesktopWindows } from "@/components/sections/machines/MachinesSection";
import type { AccountWindowAction } from "@/components/sections/machines/useAccountWindows";
import type { AccountMachineLists } from "@/hooks/useAccountMachines";
import type { AccountSummary } from "@/lib/account/status";
import type { AccountKeys } from "@/lib/account/storage";
import type { AccountMachine } from "@/lib/locations/machine-work-api";
import type { Machine } from "@/lib/locations/nodes-api";

import { AccountKeysDialog } from "./account-keys-dialog";
import { AccountMachineRow } from "./account-machine-row";
import { AddMachineDialog } from "./add-machine-dialog";
import type { AddMachineDialogProps } from "./add-machine-dialog";
import { Button } from "./button";
import { Icon } from "./icon";
import { SettingsInlineLink } from "./jev-access-note";
import { liveProps } from "./live-props";
import { MachineAccountDialog } from "./machine-account-dialog";
import type { MachineAccountDialogProps } from "./machine-account-dialog";
import { MachineRow } from "./machine-row";
import type { MachineRowProps } from "./machine-row";
import { NumberInput } from "./number-input/number-input";
import { PreviewDomainField } from "./preview-domain-field";
import type { PreviewDomainFieldProps } from "./preview-domain-field";
import { ProjectsFolderField } from "./projects-folder-field";
import type { ProjectsFolderFieldProps } from "./projects-folder-field";
import { SettingsCheckboxRow, SettingsSection, SettingsStackedField, SETTINGS_NUMBER_INPUT_CLASS } from "./settings-section";
import { toast } from "./toast";
import { t } from "../lib/i18n";

export type { DesktopWindows };

export type MachinePolicy = { known: boolean; remoteMachines: boolean };
type Setting<T> = { saving: boolean; save: (value: T) => Promise<void> };

export type MachineAccessFieldProps = {
  onChange: () => void;
  policy?: MachinePolicy;
  accountsAvailable?: boolean;
  access?: Setting<boolean> & { allowed?: boolean };
  testID?: string;
};

export type ThisComputerSectionProps = {
  policy?: MachinePolicy;
  projectsFolder?: ProjectsFolderFieldProps;
  previewDomain?: PreviewDomainFieldProps;
  agentSlots?: Setting<number> & { slots?: number; loadFailed: boolean };
  autoLocal?: Setting<boolean> & { included?: boolean; loadFailed: boolean };
  testID?: string;
};

type MachineList = {
  machines: readonly Machine[] | null;
  hubOff: boolean;
  failureText: { text: string; diagnostic?: string } | null;
  applyChange: (id: string, change: (machine: Machine | undefined) => Machine | null | undefined) => void;
};

type AccountSource = {
  machines: readonly AccountMachine[];
  connecting: string | null;
  connect: (serverId: string) => void | Promise<void>;
};

export type MachinesSectionProps = {
  windows?: DesktopWindows;
  onAdd: () => void;
  canAdd: boolean;
  onConnectPhone?: () => void;
  webAdding: boolean;
  onWebAddingDone: () => void;
  policy?: MachinePolicy;
  accountsAvailable?: boolean;
  accounts?: readonly AccountSummary[];
  accountLists?: AccountMachineLists;
  accountKeys?: readonly AccountKeys[] | null;
  machineList?: MachineList;
  accountSource?: AccountSource;
  accountWindowFor?: (serverId: string | null | undefined) => AccountWindowAction | null;
  rowProps?: (machine: Machine | null) => Partial<MachineRowProps>;
  addMachine?: AddMachineDialogProps["addMachine"];
  addErrorText?: AddMachineDialogProps["errorText"];
  accountDialog?: Pick<MachineAccountDialogProps, "accountJob" | "cancelMachineAccountJob" | "openExternalUrl" | "jobErrorText">;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function MachineAccessField(props: MachineAccessFieldProps) {
  return () => {
    const access = props.access;
    if (!props.policy?.known || !props.policy.remoteMachines || !props.accountsAvailable || access?.allowed === undefined) return null;
    const label = t("settings.machines.accountHubs.label");
    return (
      <SettingsCheckboxRow
        testID={props.testID}
        checked={access.allowed}
        disabled={access.saving}
        onChange={(next: boolean) => void access.save(next).then(props.onChange)}
        label={label}
        ariaLabel={label}
        info={t("settings.machines.accountHubs.description")}
        settingsItem="machines.account-hubs"
      />
    );
  };
}

export function ThisComputerSection(props: ThisComputerSectionProps) {
  const shown = computed(() => props.policy?.known === true && props.policy.remoteMachines);
  const slots = () => props.agentSlots;
  const auto = () => props.autoLocal;
  return () => {
    if (!shown()) return null;
    const slotLabel = t("settings.machines.slots.labelPlain");
    const autoLabel = t("settings.machines.auto");
    return (
      <SettingsSection testID={props.testID} title={t("settings.machines.thisComputer")} contentClass="gap-4">
        <View class="grid grid-cols-1 gap-4 @3xl:grid-cols-[auto_minmax(0,24rem)] @3xl:gap-10">
          <SettingsStackedField label={slotLabel} info={t("settings.machines.slots.info")} settingsItem="machines.local-slots">
            <NumberInput
              testID={props.testID ? `${props.testID}-slots` : undefined}
              value={slots()?.slots}
              min={1}
              max={64}
              disabled={slots()?.slots === undefined || slots()?.saving}
              deferExternalValueWhileFocused
              label={slotLabel}
              inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              onValueChange={(value) => void slots()?.save(value)}
            />
            {slots()?.loadFailed ? <Text accessibilityLiveRegion="polite" class={`${META} text-destructive`}>{t("settings.machines.slots.loadFailed")}</Text> : null}
          </SettingsStackedField>
          <ProjectsFolderField
            testID={props.projectsFolder?.testID}
            value={props.projectsFolder?.value}
            loadFailed={props.projectsFolder?.loadFailed}
            setValue={(value) => props.projectsFolder?.setValue?.(value)}
            save={() => props.projectsFolder?.save?.()}
          />
          <PreviewDomainField testID={props.previewDomain?.testID} previewDomain={props.previewDomain?.previewDomain} />
        </View>
        <SettingsCheckboxRow
          testID={props.testID ? `${props.testID}-auto` : undefined}
          checked={auto()?.included ?? true}
          disabled={auto()?.included === undefined || auto()?.saving}
          onChange={(next: boolean) => void auto()?.save(next)}
          label={autoLabel}
          ariaLabel={autoLabel}
          info={t("settings.machines.autoInfo")}
          settingsItem="machines.auto-local"
          footer={auto()?.loadFailed ? <Text accessibilityLiveRegion="polite" class={`${META} text-destructive`}>{t("settings.machines.autoLocal.loadFailed")}</Text> : undefined}
        />
      </SettingsSection>
    );
  };
}

export function MachinesSection(props: MachinesSectionProps) {
  const accountFor = signal<{ machine: Machine; autoStart: boolean } | null>(null);
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const shown = () => {
    if (!props.policy?.known) return null;
    if (!props.policy.remoteMachines) return "policy-off";
    return !props.windows && props.machineList?.hubOff ? null : "list";
  };
  const hasAccount = () => (props.accounts?.length ?? 0) > 0;
  const model = computed(() => {
    const list = props.machineList;
    const hubOff = list?.hubOff ?? false;
    const windows = props.windows;
    const machines = list?.machines ?? null;
    const accounts = props.accounts ?? [];
    const lists = props.accountLists?.lists ?? [];
    const keys = props.accountKeys;
    const accountDevices = new Map<string, { siteUrl: string; hasKeys: boolean }>();
    const listedComputers = new Map<string, { deviceId: string; name: string }>();
    for (const { accountId, state } of lists) {
      const account = accounts.find((entry) => entry.id === accountId);
      if (!account || state.status !== "ready") continue;
      const keyHolders = new Set(keys?.find((entry) => entry.accountId === accountId)?.devices.map((device) => device.id));
      for (const device of state.machines) {
        if (!device.serverId) continue;
        const first = accountDevices.get(device.serverId);
        accountDevices.set(device.serverId, { siteUrl: first?.siteUrl ?? account.siteUrl, hasKeys: first?.hasKeys === true || keyHolders.has(device.id) });
        if (!device.current && (device.surface === "desktop" || device.surface === "server")) {
          listedComputers.set(device.serverId, { deviceId: device.id, name: device.name });
        }
      }
    }
    const accountStatusKnown = props.accountsAvailable && lists.every(({ state }) => state.status === "ready");
    const accountStatusLoading = props.accountsAvailable && lists.some(({ state }) => state.status === "loading");
    const rows = joinMachineRows(hubOff ? [] : machines ?? [], windows?.hosts ?? [], windows?.otherServerName === undefined);
    const listedServerIds = new Set(rows.map((row) => row.serverId));
    const source = hasAccount() && !hubOff ? props.accountSource : undefined;
    const pending = source?.machines.filter((machine) => machine.serverId && machine.nodeId === null && !listedServerIds.has(machine.serverId)) ?? [];
    const managed = new Set(source?.machines.map((machine) => machine.serverId));
    const accountOnly = [...listedComputers].filter(([serverId]) => !listedServerIds.has(serverId) && !managed.has(serverId));
    const failure = hubOff ? null : list?.failureText;
    const loading = (machines === null && !hubOff && !failure) || windows?.loading === true;
    const hasRows = rows.length > 0 || pending.length > 0 || accountOnly.length > 0;
    return { accountDevices, accountStatusKnown, accountStatusLoading, rows, pending, accountOnly, failure, loading, hasRows, connecting: source?.connecting };
  });
  const accountTarget = () => {
    const target = accountFor();
    return target && props.machineList?.machines?.find((machine) => machine.id === target.machine.id)?.reach !== "refused" ? target : null;
  };
  const applyChange: MachineList["applyChange"] = (id, change) => props.machineList?.applyChange(id, change);
  return (
    <>
      <If when={shown() === "policy-off"}>
        <SettingsSection testID={props.testID} title={t("settings.machines.others.title")} info={t("settings.machines.description")} settingsItem="machines.list">
          <Text class={`${META} text-muted-foreground`}>{t("settings.machines.policyOff")}</Text>
        </SettingsSection>
      </If>
      <If when={shown() === "list"}>
        <SettingsSection
          testID={props.testID}
          title={t("settings.machines.others.title")}
          info={t("settings.machines.description")}
          settingsItem="machines.list"
          headerAction={props.canAdd ? (
            <Button testID={partID("add")} size="sm" variant="outline" onPress={() => props.onAdd()}>
              <Icon name="add" class="size-4" />
              <Text>{t("settings.machines.add.short")}</Text>
            </Button>
          ) : undefined}
          contentClass="gap-3"
        >
          <If when={model().failure}>{(failure) => (
            <View testID={partID("failure")} accessibilityLiveRegion="polite">
              <Text class={`${META} text-destructive`}>{failure().text}</Text>
              {failure().diagnostic ? <Text class={`${META} text-muted-foreground`} style={{ direction: "ltr" }}>{failure().diagnostic}</Text> : null}
            </View>
          )}</If>
          <If when={model().loading && model().rows.length === 0}>
            <Text testID={partID("loading")} class={`${META} text-muted-foreground`}>{t("settings.machines.loading")}</Text>
          </If>
          <If when={!model().loading && !model().hasRows}>
            <View testID={partID("empty")} class={`gap-1 ${META} text-muted-foreground`}>
              <Text>{t("settings.machines.empty")}</Text>
              <If when={hasAccount()}><Text>{t("settings.machines.emptyAccount")}</Text></If>
              <If when={props.onConnectPhone !== undefined}>
                <SettingsInlineLink testID={partID("phone")} onClick={() => props.onConnectPhone?.()}>{t("settings.machines.devices.connectPhoneAction")}</SettingsInlineLink>
              </If>
            </View>
          </If>
          <If when={model().hasRows}>
            <View class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <Each of={model().rows} key={(row) => row.key}>{(row) => {
                const hubMachine = () => row().machine?.linked ? row().machine : null;
                const account = () => {
                  const { serverId } = row();
                  return (serverId ? model().accountDevices.get(serverId) : undefined) ?? (model().accountStatusKnown && serverId ? null : undefined);
                };
                const setUpAccount = () => {
                  const machine = hubMachine();
                  if (machine) accountFor.set({ machine, autoStart: false });
                };
                return (
                  <View testID={partID(`row-${row().key}`)}>
                    <MachineRow
                      {...liveProps(() => props.rowProps?.(row().machine) ?? {})}
                      machine={row().machine}
                      controls={props.windows ? row().hosts.map(props.windows.controlsFor) : []}
                      onChange={applyChange}
                      onPairAgain={() => props.onAdd()}
                      account={account()}
                      accountPending={Boolean(row().serverId) && model().accountStatusLoading === true}
                      onSetUpAccount={hasAccount() && hubMachine()?.reach === "online" ? setUpAccount : undefined}
                      accountWindow={props.accountWindowFor?.(row().serverId) ?? null}
                    />
                  </View>
                );
              }}</Each>
              <Each of={model().pending} key={(machine) => machine.deviceId}>{(machine) => (
                <View testID={partID(`pending-${machine().deviceId}`)}>
                  <AccountMachineRow
                    machine={machine()}
                    busy={model().connecting === machine().serverId}
                    onConnect={() => {
                      const { serverId } = machine();
                      if (serverId) void props.accountSource?.connect(serverId);
                    }}
                    accountWindow={props.accountWindowFor?.(machine().serverId) ?? null}
                    account={model().accountDevices.get(machine().serverId ?? "")}
                  />
                </View>
              )}</Each>
              <Each of={model().accountOnly} key={([serverId]) => serverId}>{(entry) => (
                <View testID={partID(`account-${entry()[1].deviceId}`)}>
                  <AccountMachineRow
                    machine={{ name: entry()[1].name, serverId: entry()[0], state: "not-connected", error: null }}
                    accountWindow={props.accountWindowFor?.(entry()[0]) ?? null}
                    account={model().accountDevices.get(entry()[0])}
                  />
                </View>
              )}</Each>
            </View>
          </If>
          <If when={props.webAdding}>
            <AddMachineDialog
              testID={partID("add-dialog")}
              addMachine={props.addMachine}
              errorText={props.addErrorText}
              onClose={() => props.onWebAddingDone()}
              onAdded={(machine: Machine, updated: boolean, installed: boolean) => {
                props.onWebAddingDone();
                applyChange(machine.id, () => machine);
                if (updated) toast.success(t("settings.machines.renewed", { name: machine.name }));
                if (hasAccount() && !updated) accountFor.set({ machine, autoStart: installed });
              }}
            />
          </If>
          <If when={accountTarget()}>{(target) => (
            <MachineAccountDialog
              {...liveProps(() => props.accountDialog ?? {})}
              testID={partID("account-dialog")}
              machine={target().machine}
              autoStart={target().autoStart}
              onClose={() => { accountFor.set(null); props.accountLists?.reload(); }}
            />
          )}</If>
          <If when={props.windows !== undefined}><AccountKeysDialog /></If>
        </SettingsSection>
      </If>
    </>
  );
}
