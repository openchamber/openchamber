import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { isListedAccountMachine, phoneMachineRows } from "@/apps/mobileHubMachine";
import type { PhoneConnectTarget, PhoneMachineRow } from "@/apps/mobileHubMachine";
import { accountFailureMessage } from "@/components/sections/account/accountFailure";
import { machineConnectProblemText } from "@/components/sections/account/machineConnectProblem";
import type { MachineConnectState } from "@/hooks/useAccountMachineConnect";
import type { AccountMachineLists } from "@/hooks/useAccountMachines";
import type { MachineConnector } from "@/lib/account/machineConnectFlow";
import type { AccountMachine } from "@/lib/account/machines";
import type { AccountStatus, SignInState } from "@/lib/account/status";
import type { Machine } from "@/lib/locations/nodes-api";
import type { AccountActionResult } from "@/stores/useOpenChamberAccountStore";

import { AccountPage } from "./account-page";
import { DeviceFlowCode } from "./device-flow-code";
import { Icon } from "./icon";
import { MobileFullscreenSurface } from "./mobile-fullscreen-surface";
import { MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { PhoneDeviceRequests } from "./phone-device-requests";
import { direction, getInlineStartSide, t, translate } from "../lib/i18n";
import { captureRuntimeInstance } from "../state/runtime-switch";

type SignIn = {
  start: () => Promise<AccountActionResult<SignInState>>;
  cancel: () => void;
  openExternal: (url: string) => void;
};

export type MobileMachinesProps = {
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
  welcome: boolean;
  hub: ((target: PhoneConnectTarget) => void) | null;
  accountStatus?: AccountStatus | null;
  accountLists?: AccountMachineLists["lists"];
  accountConnect?: { state: MachineConnectState; connect: (accountId: string, machine: AccountMachine) => void };
  hubMachines?: readonly Machine[];
  signIn?: SignIn;
  hasPhoneDeviceRequests?: boolean;
  subscribeAccountStatus?: () => () => void;
  subscribeWelcomeLinks?: (reveal: () => void) => () => void;
  testID?: string;
};

type RowIcon = "macbook" | "server" | "user";

const rowHint = (row: PhoneMachineRow, own: MachineConnectState) => {
  if (row.connect?.via === "hub") return t("mobile.instances.hub.connect");
  const machine = row.account?.machine;
  if (!machine) return "";
  switch (own?.phase) {
    case "connecting": return t("settings.account.machines.connecting");
    case "approval": return t("settings.account.machines.approvalNeeded");
    case "failed": return machineConnectProblemText(translate, own.problem, machine.name);
    default:
      if (machine.routeCheck === "refused") return t("settings.account.machines.routeRefused", { machine: machine.name });
      return machine.online ? t("settings.account.machines.online") : t("mobile.connect.account.offline");
  }
};

function MachineRow(props: {
  title: string;
  hint: string;
  titleDirection?: "auto";
  icon: RowIcon;
  disabled?: boolean;
  busy?: boolean;
  warning?: boolean;
  wrapHint?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <View testID={props.testID} role="button" focusable accessibilityLabel={`${props.title} ${props.hint}`}
      disabled={props.disabled} onPress={props.onPress}
      class="min-h-[31px] min-w-0 flex-row items-center gap-2.5 rounded-[7px] px-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium pointer-coarse:min-h-11 active:bg-interactive-hover disabled:opacity-50">
      <Icon name={props.icon} class="size-4 text-muted-foreground" />
      <View class="min-w-0 flex-1 py-1.5">
        <Text class="min-w-0 truncate text-start" style={props.titleDirection ? { writingDirection: props.titleDirection, textAlign: getInlineStartSide(direction()) } : undefined}>{props.title}</Text>
        <Text class={`text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal ${props.warning ? "text-status-warning" : "text-muted-foreground"} ${props.wrapHint ? "whitespace-normal" : "truncate"}`}>{props.hint}</Text>
      </View>
      {props.busy ? <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" /> : null}
    </View>
  );
}

function MobileAccountSignIn(props: { signIn?: SignIn; waiting?: SignInState | null; testID?: string }) {
  const busy = signal(false);
  const failure = signal<string | null>(null);
  let mounted = true;
  cleanup(() => { mounted = false; });
  const start = async () => {
    const flow = props.signIn;
    if (!flow || busy()) return;
    const current = captureRuntimeInstance();
    busy.set(true);
    failure.set(null);
    try {
      const result = await flow.start();
      if (!mounted || !current()) return;
      if (!result.ok) {
        failure.set(accountFailureMessage(translate, result.reason));
        return;
      }
      flow.openExternal(result.value.verificationUriComplete ?? result.value.verificationUri);
    } catch {
      if (mounted && current()) failure.set(accountFailureMessage(translate, { kind: "failed", message: null }));
    } finally {
      if (mounted) busy.set(false);
    }
  };
  const open = (flow: SignInState) => props.signIn?.openExternal(flow.verificationUriComplete ?? flow.verificationUri);
  return () => {
    const waiting = props.waiting;
    return waiting ? (
      <View class="px-2 pt-2">
        <DeviceFlowCode testID={props.testID ? `${props.testID}-code` : undefined} title={t("settings.account.flow.title")} code={waiting.userCode}
          description={t("settings.account.flow.description", { host: new URL(waiting.verificationUri).host })}
          openLabel={t("settings.account.actions.openBrowser")} onOpen={() => open(waiting)}
          onCancel={() => props.signIn?.cancel()} disabled={false} />
      </View>
    ) : (
      <MobileSheetSection title={t("mobile.connect.account.title")}>
        <MachineRow testID={props.testID} icon="user" disabled={busy()} onPress={() => void start()}
          title={t("mobile.connect.account.signIn")} hint={failure() ?? t("mobile.connect.account.signInHint")}
          warning={failure() !== null} wrapHint={failure() !== null} />
      </MobileSheetSection>
    );
  };
}

export function MobileMachines(props: MobileMachinesProps) {
  const accountOpen = signal(false);
  let root: ViewRef | null = null;
  effect(() => {
    const subscribe = props.subscribeAccountStatus;
    return untracked(() => subscribe?.());
  });
  effect(() => {
    const subscribe = props.subscribeWelcomeLinks;
    if (props.welcome) return untracked(() => subscribe?.(() => root?.reveal({ vertical: "end" })));
  });

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const status = () => props.accountStatus?.available ? props.accountStatus : null;
  const accounts = () => status()?.accounts ?? [];
  const signedOut = computed(() => status() !== null && accounts().length === 0);
  const lists = () => (props.accountLists ?? []).filter(({ accountId }) => accounts().some(({ id }) => id === accountId));
  const connectState = () => props.accountConnect?.state ?? null;
  const loaded = () => lists().flatMap(({ accountId, state }) =>
    state.status === "ready" ? [{ accountId, machines: state.machines }] : []);
  const rows = () => {
    const state = connectState();
    return phoneMachineRows(loaded(), props.hub ? props.hubMachines ?? [] : [], props.savedIds, state?.phase === "failed" ? state.machineId : null);
  };
  const accountRows = (count: number) => {
    const current = lists();
    if (!props.welcome || current.some(({ state }) => state.status === "loading")) return [];
    const anyListed = loaded().some(({ machines }) => machines.some(isListedAccountMachine));
    return current.filter(({ state }) => state.status === "failed" || (count === 0 && !anyListed));
  };
  const openRow = (row: PhoneMachineRow) => {
    if (props.disabled || connectState()?.phase === "connecting") return;
    if (row.connect?.via === "account") props.accountConnect?.connect(row.connect.entry.accountId, row.connect.entry.machine);
    else if (row.connect?.via === "hub") props.hub?.(row.connect.target);
  };
  const displayRows = () => {
    const items = rows();
    const summaries = accountRows(items.length);
    return items.length > 0 || summaries.length > 0 ? (
      <MobileSheetSection title={t("mobile.instances.machines.title")}>
        {items.map((row) => {
          const state = connectState();
          const own = state?.machineId === row.account?.machine.id ? state : null;
          const warning = row.connect?.via !== "hub" && (own?.phase === "failed" || (!own && row.account?.machine.routeCheck === "refused"));
          return (
            <MachineRow testID={id(row.key)} icon={row.account?.machine.surface === "desktop" ? "macbook" : "server"}
              title={row.name} titleDirection="auto" hint={rowHint(row, own)} disabled={props.disabled || state?.phase === "connecting"}
              warning={warning} wrapHint={warning} busy={own?.phase === "connecting"}
              onPress={row.connect ? () => openRow(row) : undefined} />
          );
        })}
        {summaries.map(({ accountId, state }) => {
          const account = accounts().find((entry) => entry.id === accountId);
          return account ? (
            <MachineRow testID={id(`account-${accountId}`)} icon="user" title={account.email} titleDirection="auto" wrapHint
              hint={t(state.status === "failed" ? "settings.account.machines.loadFailed" : "mobile.connect.account.noMachines")}
              onPress={() => accountOpen.set(true)} />
          ) : null;
        })}
      </MobileSheetSection>
    ) : null;
  };

  return (
    <View testID={props.testID} ref={(node) => { root = node; }}>
      {accountOpen() ? (
        <MobileFullscreenSurface open onClose={() => accountOpen.set(false)} ariaLabel={t("settings.page.account.title")} title={t("settings.page.account.title")}>
          <AccountPage />
        </MobileFullscreenSurface>
      ) : null}
      {signedOut() ? <MobileAccountSignIn signIn={props.signIn} waiting={status()?.signIn?.state === "waiting" ? status()?.signIn : null} testID={id("sign-in")} /> : null}
      {props.welcome && accounts().length > 0 ? (
        <View class={props.hasPhoneDeviceRequests ? "px-2 pb-2" : "hidden"}>{props.hasPhoneDeviceRequests ? <PhoneDeviceRequests /> : null}</View>
      ) : null}
      {displayRows()}
    </View>
  );
}
