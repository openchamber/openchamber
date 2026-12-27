import { computed, signal, Text, View } from "nsh";

import { joinMachineRows } from "@/components/sections/machines/machine-rows";
import type { AccountWindowAction } from "@/components/sections/machines/useAccountWindows";
import type { AccountMachineLists } from "@/hooks/useAccountMachines";
import type { AccountSummary } from "@/lib/account/status";
import type { AccountKeys } from "@/lib/account/storage";
import type { DesktopHost } from "@/lib/desktopHosts";
import type { AccountMachine } from "@/lib/locations/machine-work-api";
import type { Machine } from "@/lib/locations/nodes-api";

import { AccountKeysDialog } from "./account-keys-dialog";
import { AccountMachineRow } from "./account-machine-row";
import { AddMachineDialog } from "./add-machine-dialog";
import type { AddMachineDialogProps } from "./add-machine-dialog";
import { textDirection } from "./composer-context-model";
import { SettingsInlineLink } from "./jev-access-note";
import { liveProps } from "./live-props";
import { MachineAccountDialog } from "./machine-account-dialog";
import type { MachineAccountDialogProps } from "./machine-account-dialog";
import type { MachineAccount } from "./machine-account-facts";
import { MachineRow } from "./machine-row";
import type { MachineRowProps, MachineWindowControls } from "./machine-row";
import { NumberInput } from "./number-input/number-input";
import { PreviewDomainField } from "./preview-domain-field";
import type { PreviewDomainFieldProps } from "./preview-domain-field";
import { ProjectsFolderField } from "./projects-folder-field";
import type { ProjectsFolderFieldProps } from "./projects-folder-field";
import { SettingsAddButton } from "./settings-add-button";
import { SettingsCheckboxRow, SettingsSection, SettingsStackedField, SETTINGS_NUMBER_INPUT_CLASS } from "./settings-section";
import { toast } from "./toast";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";

export type DesktopWindows = {
  hosts: readonly DesktopHost[];
  loading: boolean;
  otherServerName?: string | undefined;
  controlsFor: (host: DesktopHost) => MachineWindowControls;
};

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
  isMobile?: boolean;
  accountDialog?: Pick<MachineAccountDialogProps, "accountJob" | "cancelMachineAccountJob" | "openExternalUrl" | "jobErrorText">;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const remoteAllowed = (policy: MachinePolicy | undefined) => policy?.known === true && policy.remoteMachines;

const sameAccount = (a: MachineAccount | undefined, b: MachineAccount | undefined) => a?.siteUrl === b?.siteUrl && a?.hasKeys === b?.hasKeys;

export function MachineAccessField(props: MachineAccessFieldProps) {
  return (
    <If when={remoteAllowed(props.policy) && Boolean(props.accountsAvailable) && props.access?.allowed !== undefined}>
      <SettingsCheckboxRow
        testID={props.testID}
        checked={props.access?.allowed ?? false}
        busy={props.access?.saving}
        onChange={(next: boolean) => void props.access?.save(next).then(() => props.onChange())}
        label={t("settings.machines.accountHubs.label")}
        ariaLabel={t("settings.machines.accountHubs.label")}
        info={t("settings.machines.accountHubs.description")}
        settingsItem="machines.account-hubs"
      />
    </If>
  );
}

export function ThisComputerSection(props: ThisComputerSectionProps) {
  const autoFailed = computed(() => props.autoLocal?.loadFailed === true);
  return (
    <If when={remoteAllowed(props.policy)}>
      <SettingsSection testID={props.testID} title={t("settings.machines.thisComputer")} contentClass="gap-4">
        <View class="grid grid-cols-1 gap-4 @3xl:grid-cols-[auto_minmax(0,24rem)] @3xl:gap-10">
          <SettingsStackedField label={t("settings.machines.slots.labelPlain")} info={t("settings.machines.slots.info")} settingsItem="machines.local-slots">
            <NumberInput
              testID={props.testID ? `${props.testID}-slots` : undefined}
              value={props.agentSlots?.slots}
              min={1}
              max={64}
              disabled={props.agentSlots?.slots === undefined || props.agentSlots.saving}
              deferExternalValueWhileFocused
              label={t("settings.machines.slots.labelPlain")}
              inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              onValueChange={(value) => void props.agentSlots?.save(value)}
            />
            <If when={props.agentSlots?.loadFailed}>
              <Text accessibilityLiveRegion="polite" class={`${META} text-destructive`}>{t("settings.machines.slots.loadFailed")}</Text>
            </If>
          </SettingsStackedField>
          <ProjectsFolderField {...liveProps(() => props.projectsFolder ?? {})} />
          <PreviewDomainField {...liveProps(() => props.previewDomain ?? {})} />
        </View>
        <SettingsCheckboxRow
          testID={props.testID ? `${props.testID}-auto` : undefined}
          checked={props.autoLocal?.included ?? true}
          disabled={props.autoLocal?.included === undefined} busy={props.autoLocal?.saving}
          onChange={(next: boolean) => void props.autoLocal?.save(next)}
          label={t("settings.machines.auto")}
          ariaLabel={t("settings.machines.auto")}
          info={t("settings.machines.autoInfo")}
          settingsItem="machines.auto-local"
          footer={autoFailed() ? <Text accessibilityLiveRegion="polite" class={`${META} text-destructive`}>{t("settings.machines.autoLocal.loadFailed")}</Text> : undefined}
        />
      </SettingsSection>
    </If>
  );
}

export function MachinesSection(props: MachinesSectionProps) {
  const accountFor = signal<{ machine: Machine; autoStart: boolean } | null>(null);
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const allowed = computed(() => remoteAllowed(props.policy));
  const shown = computed(() => props.policy?.known === true && (!allowed() || Boolean(props.windows) || !props.machineList?.hubOff));
  const hasAccount = computed(() => (props.accounts?.length ?? 0) > 0);
  const fromAccounts = computed(() => {
    const accounts = props.accounts ?? [];
    const lists = props.accountLists?.lists ?? [];
    const keys = props.accountKeys;
    const devices = new Map<string, MachineAccount>();
    const computers = new Map<string, { deviceId: string; name: string }>();
    for (const { accountId, state } of lists) {
      const account = accounts.find((entry) => entry.id === accountId);
      if (!account || state.status !== "ready") continue;
      const keyHolders = new Set(keys?.find((entry) => entry.accountId === accountId)?.devices.map((device) => device.id));
      for (const device of state.machines) {
        if (!device.serverId) continue;
        const first = devices.get(device.serverId);
        devices.set(device.serverId, { siteUrl: first?.siteUrl ?? account.siteUrl, hasKeys: first?.hasKeys === true || keyHolders.has(device.id) });
        if (!device.current && (device.surface === "desktop" || device.surface === "server")) {
          computers.set(device.serverId, { deviceId: device.id, name: device.name });
        }
      }
    }
    return {
      devices,
      computers,
      known: props.accountsAvailable === true && lists.every(({ state }) => state.status === "ready"),
      loading: props.accountsAvailable === true && lists.some(({ state }) => state.status === "loading"),
    };
  });
  const accountOf = (serverId: string | null | undefined) => (serverId ? fromAccounts().devices.get(serverId) : undefined);
  const cards = computed(() => {
    const list = props.machineList;
    const hubOff = list?.hubOff ?? false;
    const machines = list?.machines ?? null;
    const windows = props.windows;
    const rows = joinMachineRows(hubOff ? [] : machines ?? [], windows?.hosts ?? [], windows?.otherServerName === undefined);
    const listedServerIds = new Set(rows.map((row) => row.serverId));
    const source = hasAccount() && !hubOff ? props.accountSource : undefined;
    const pending = source?.machines.filter((machine) => machine.serverId && machine.nodeId === null && !listedServerIds.has(machine.serverId)) ?? [];
    const managed = new Set(source?.machines.map((machine) => machine.serverId));
    const accountOnly = [...fromAccounts().computers]
      .filter(([serverId]) => !listedServerIds.has(serverId) && !managed.has(serverId))
      .map(([serverId, device]) => ({ serverId, ...device }));
    const failure = hubOff ? null : list?.failureText ?? null;
    const loading = (machines === null && !hubOff && !failure) || windows?.loading === true;
    return { rows, pending, accountOnly, failure, loading, hasRows: rows.length > 0 || pending.length > 0 || accountOnly.length > 0 };
  });
  const accountTarget = computed(() => {
    const target = accountFor();
    return target && props.machineList?.machines?.find((machine) => machine.id === target.machine.id)?.reach !== "refused" ? target : null;
  });
  return (
    <If when={shown()}>
      <If
        when={allowed()}
        else={(
          <SettingsSection testID={props.testID} title={t("settings.machines.others.title")} info={t("settings.machines.description")} settingsItem="machines.list">
            <Text class={`${META} text-muted-foreground`}>{t("settings.machines.policyOff")}</Text>
          </SettingsSection>
        )}
      >
        <SettingsSection
          testID={props.testID}
          title={t("settings.machines.others.title")}
          info={t("settings.machines.description")}
          settingsItem="machines.list"
          headerAction={props.canAdd ? (
            <SettingsAddButton testID={partID("add")} settingsItem="machines.add" label={t("settings.machines.add.short")} onPress={() => props.onAdd()} />
          ) : undefined}
          contentClass="gap-3"
        >
          <If when={cards().failure}>
            {(failure) => (
              <View testID={partID("failure")} accessibilityLiveRegion="polite">
                <Text class={`${META} text-destructive`} style={{ direction: textDirection(failure().text) }}>{failure().text}</Text>
                <If when={failure().diagnostic}><Text class={`${META} text-muted-foreground`} style={{ direction: "ltr" }}>{failure().diagnostic}</Text></If>
              </View>
            )}
          </If>
          <If when={cards().loading && cards().rows.length === 0}>
            <Text testID={partID("loading")} class={`${META} text-muted-foreground`}>{t("settings.machines.loading")}</Text>
          </If>
          <If when={!cards().loading && !cards().hasRows}>
            <View testID={partID("empty")} class={`gap-1 ${META} text-muted-foreground`}>
              <Text>{t("settings.machines.empty")}</Text>
              <If when={hasAccount()}><Text>{t("settings.machines.emptyAccount")}</Text></If>
              <If when={Boolean(props.onConnectPhone)}>
                <SettingsInlineLink testID={partID("phone")} onClick={() => props.onConnectPhone?.()}>{t("settings.machines.devices.connectPhoneAction")}</SettingsInlineLink>
              </If>
            </View>
          </If>
          <If when={cards().hasRows}>
            <View class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <Each of={cards().rows} key={(row) => row.key}>
                {(row) => {
                  const given = computed(() => props.rowProps?.(row().machine) ?? {});
                  const account = memo(() => accountOf(row().serverId), sameAccount);
                  const canSetUp = computed(() => hasAccount() && row().machine?.linked === true && row().machine?.reach === "online");
                  const setUp = () => {
                    const { machine } = row();
                    if (machine) accountFor.set({ machine, autoStart: false });
                  };
                  return (
                    <View testID={partID(`row-${row().key}`)}>
                      <MachineRow
                        {...liveProps<Partial<MachineRowProps>>(given)}
                        isMobile={props.isMobile}
                        machine={row().machine}
                        controls={props.windows ? row().hosts.map(props.windows.controlsFor) : []}
                        onChange={(id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => props.machineList?.applyChange(id, change)}
                        onPairAgain={() => props.onAdd()}
                        account={account() ?? (fromAccounts().known && row().serverId ? null : undefined)}
                        accountPending={Boolean(row().serverId) && fromAccounts().loading}
                        onSetUpAccount={canSetUp() ? setUp : undefined}
                        accountWindow={props.accountWindowFor?.(row().serverId) ?? null}
                      />
                    </View>
                  );
                }}
              </Each>
              <Each of={cards().pending} key={(machine) => machine.deviceId}>
                {(machine) => {
                  const account = memo(() => accountOf(machine().serverId), sameAccount);
                  return (
                    <View testID={partID(`pending-${machine().deviceId}`)}>
                      <AccountMachineRow
                        isMobile={props.isMobile}
                        machine={machine()}
                        busy={props.accountSource?.connecting === machine().serverId}
                        onConnect={() => {
                          const { serverId } = machine();
                          if (serverId) void props.accountSource?.connect(serverId);
                        }}
                        accountWindow={props.accountWindowFor?.(machine().serverId) ?? null}
                        account={account()}
                      />
                    </View>
                  );
                }}
              </Each>
              <Each of={cards().accountOnly} key={(device) => device.deviceId}>
                {(device) => {
                  const account = memo(() => accountOf(device().serverId), sameAccount);
                  return (
                    <View testID={partID(`account-${device().deviceId}`)}>
                      <AccountMachineRow
                        isMobile={props.isMobile}
                        machine={{ name: device().name, serverId: device().serverId, state: "not-connected", error: null }}
                        accountWindow={props.accountWindowFor?.(device().serverId) ?? null}
                        account={account()}
                      />
                    </View>
                  );
                }}
              </Each>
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
                props.machineList?.applyChange(machine.id, () => machine);
                if (updated) toast.success(t("settings.machines.renewed", { name: machine.name }));
                if (hasAccount() && !updated) accountFor.set({ machine, autoStart: installed });
              }}
            />
          </If>
          <If when={accountTarget()}>
            {(target) => (
              <MachineAccountDialog
                {...liveProps(() => props.accountDialog ?? {})}
                testID={partID("account-dialog")}
                machine={target().machine}
                autoStart={target().autoStart}
                onClose={() => { accountFor.set(null); props.accountLists?.reload(); }}
              />
            )}
          </If>
          <If when={Boolean(props.windows)}><AccountKeysDialog /></If>
        </SettingsSection>
      </If>
    </If>
  );
}
