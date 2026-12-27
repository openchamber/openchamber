import { effect, Image, platform, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { accountFailureMessage } from "@/components/sections/account/accountFailure";
import type { AccountStatus, AccountSummary, SignInState } from "@/lib/account/status";
import type { accountActions } from "@/stores/useOpenChamberAccountStore";
import { useUIStore } from "@/stores/useUIStore";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { AccountStorageSection, type AccountStorageSectionProps } from "./account-storage-section";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { DeviceFlowCode } from "./device-flow-code";
import { Icon } from "./icon";
import { SettingsInlineLink } from "./jev-access-note";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsBadge, SettingsSection, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";

export type AccountPageProps = {
  status?: AccountStatus | null;
  loadFailed?: boolean;
  actions?: Pick<typeof accountActions, "refresh" | "startSignIn" | "cancelSignIn" | "signOut">;
  avatarSource?: (account: AccountSummary) => string | null;
  devicesUrl?: (siteUrl: string) => string;
  phone?: boolean;
  phoneNotifications?: JSX.Element;
  openExternal?: (url: string) => void;
  onStorageSignOut?: AccountStorageSectionProps["onSignOut"];
  testID?: string;
} & Pick<AccountStorageSectionProps, "storage" | "storageDraft" | "enrolmentFlows" | "pendingLink" | "failureMessage" | "saveArchive" | "storageRequestErrorCode" | "signInsHereToo" | "extensionRemovals">;

const nameOf = (account: AccountSummary) => [account.firstName, account.lastName].filter(Boolean).join(" ").trim() || account.email;
const TILE = "bg-foreground/6 dark:bg-foreground/[4.5%]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function AccountRow(props: {
  account: AccountSummary; busy: boolean; showOwner: boolean; avatar: string | null;
  open: (url: string) => void; devicesUrl: (siteUrl: string) => string; signOut: () => void; testID?: string;
  first: boolean; last: boolean;
}) {
  const name = () => nameOf(props.account);
  const hasName = () => name() !== props.account.email;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View testID={props.testID}
      class={`flex-col gap-2 ${props.first ? "pt-0" : "pt-3"} ${props.last ? "pb-0" : "pb-3"} @xl:flex-row @xl:items-center @xl:gap-3`}
    >
      <View class="min-w-0 flex-1 flex-row items-center gap-3">
        {props.avatar ? (
          <Image src={props.avatar} testID={id("avatar")} role="image" accessibilityLabel={t("settings.account.avatarAlt", { name: name() })}
            class={`size-9 shrink-0 rounded-full object-cover ${TILE}`}
          />
        ) : (
          <View testID={id("avatar-fallback")} class={`size-9 shrink-0 items-center justify-center rounded-full ${TILE}`}>
            <Icon name="user-3" class="size-4 text-muted-foreground" />
          </View>
        )}
        <View class="min-w-0 shrink">
          <View class="min-w-0 flex-row items-center gap-2">
            <Text class="min-w-0 shrink truncate text-[13.5px] leading-5 text-foreground">{name()}</Text>
            {props.showOwner ? <Text class={`shrink-0 rounded-full px-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground ${TILE}`}>{t("settings.account.ownerBadge")}</Text> : null}
          </View>
          <View class={`min-w-0 flex-row items-center gap-1.5 text-muted-foreground ${META}`}>
            {hasName() ? <Text class="shrink truncate">{props.account.email}</Text> : null}
            {props.account.managedBy ? [
              hasName() ? <Text accessibilityElementsHidden>·</Text> : null,
              <Text class="shrink truncate">{t("settings.account.managedBy", { org: props.account.managedBy })}</Text>,
            ] : null}
          </View>
        </View>
      </View>
      <View class="flex-row flex-wrap gap-2 ps-10 @xl:ms-auto @xl:ps-0">
        <Button testID={id("manage")} size="sm" variant="ghost" accessibilityLabel={t("settings.account.actions.manage")} onPress={() => props.open(`${props.account.siteUrl}/account/`)}>
          <Text>{t("settings.account.actions.manage")}</Text>
          <Icon name="external-link" class="size-3.5" />
        </Button>
        <Button testID={id("devices")} size="sm" variant="ghost" accessibilityLabel={t("settings.account.machines.manageDevices")} onPress={() => props.open(props.devicesUrl(props.account.siteUrl))}>
          <Text>{t("settings.account.machines.manageDevices")}</Text>
          <Icon name="external-link" class="size-3.5" />
        </Button>
        <Button testID={id("signout")} size="sm" variant="outline" disabled={props.busy} onPress={props.signOut} label={t("settings.account.actions.signOut")} />
      </View>
    </View>
  );
}

const endedMessage = (signIn: SignInState) => {
  switch (signIn.state) {
    case "denied": return t("settings.account.signIn.denied");
    case "expired": return t("settings.account.signIn.expired");
    case "failed": return t("settings.account.signIn.failed");
    case "waiting": return null;
  }
};

const openHttp = (url: string) => {
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  if (parsed.protocol === "https:" || parsed.protocol === "http:") void openUrl(parsed.href);
};

export function AccountPage(props: AccountPageProps = {}) {
  const busy = signal<string | null>(null);
  const { confirm, dialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  const phone = () => props.phone ?? (platform.os === "android" || platform.os === "ios");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const open = (url: string) => (props.openExternal ?? openHttp)(url);
  const devicesUrl = (site: string) => props.devicesUrl?.(site) ?? new URL("/account/#devices", site).href;
  effect(() => { void untracked(() => props.actions?.refresh()); });

  const start = async () => {
    if (!props.actions || busy()) return;
    busy.set("sign-in");
    try {
      const result = await props.actions.startSignIn();
      if (!result.ok) toast.error(accountFailureMessage(translate, result.reason));
      else open(result.value.verificationUriComplete ?? result.value.verificationUri);
    } finally {
      busy.set(null);
    }
  };
  const cancel = async () => {
    if (!props.actions || busy()) return;
    busy.set("cancel");
    try {
      await props.actions.cancelSignIn();
    } finally {
      busy.set(null);
    }
  };
  const signOut = async (account: AccountSummary) => {
    const actions = props.actions;
    if (!actions || busy()) return;
    const allowed = await confirm({
      title: t("settings.account.signOutConfirm.title", { email: account.email }),
      message: t(phone() ? "settings.account.signOutConfirm.phone" : "settings.account.signOutConfirm.server"),
      action: t("settings.account.signOutConfirm.action"),
      destructive: true,
    });
    if (!allowed || busy()) return;
    busy.set(account.id);
    try {
      const result = await actions.signOut(account.id);
      if (!result.ok) toast.error(accountFailureMessage(translate, result.reason));
      else toast.success(t(result.value.revoked ? "settings.account.toast.signedOut" : "settings.account.toast.signedOutOffline", { email: account.email }));
    } finally {
      busy.set(null);
    }
  };
  const signedIn = () => props.status?.available && props.status.accounts.length > 0 ? props.status.accounts : null;
  const content = () => {
    const status = props.status;
    if (!status) return props.loadFailed ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.account.loadFailed")}</Text> : null;
    if (!status.available) return <Text class={SETTINGS_HELPER_CLASS}>{t(status.reason === "enterprise_mode" ? "settings.account.enterprise" : "settings.account.notLaunched")}</Text>;

    const { accounts, signIn, reachable } = status;
    const waiting = signIn?.state === "waiting" ? signIn : null;
    const ended = signIn && !waiting ? endedMessage(signIn) : null;
    const owner = accounts.find((account) => account.owner);
    const site = accounts[0]?.siteUrl;
    const conflict = status.machine?.relay === "conflict" ? t("settings.account.machine.relayConflict") : null;
    const line = ended ?? (!reachable ? t("settings.account.unreachable") : conflict);
    return (
      <>
        <SettingsSection
          title={t("settings.account.section.account")}
          titleAccessory={status.production ? null : <SettingsBadge>{t("settings.account.testServer", { host: status.apiHost })}</SettingsBadge>}
          info={t(phone() ? "settings.account.info.phone" : "settings.account.info.server")}
          settingsItem="account.signin"
        >
          <View class="gap-3">
            {accounts.length ? (
              <View>
                {accounts.map((account, index) => (
                  <View class={index === 0 ? undefined : "border-t border-surface-subtle"}>
                    <AccountRow testID={id(`account-${account.id}`)} account={account} busy={busy() !== null}
                      first={index === 0} last={index === accounts.length - 1}
                      avatar={props.avatarSource?.(account) ?? null} showOwner={accounts.length > 1 && account.owner}
                      open={open} devicesUrl={devicesUrl} signOut={() => void signOut(account)}
                    />
                  </View>
                ))}
              </View>
            ) : (
              <View class="flex-row flex-wrap items-center justify-between gap-3">
                <Text class="text-[13.5px] leading-5 text-foreground">{t("settings.account.signedOut")}</Text>
                {waiting ? null : <Button size="sm" testID={id("signin")} disabled={busy() !== null} onPress={() => void start()} label={t("settings.account.actions.signIn")} />}
              </View>
            )}
            {waiting ? <DeviceFlowCode
              testID={id("flow")} title={t("settings.account.flow.title")} code={waiting.userCode}
              description={t("settings.account.flow.description", { host: new URL(waiting.verificationUri).host })}
              openLabel={t("settings.account.actions.openBrowser")}
              onOpen={() => open(waiting.verificationUriComplete ?? waiting.verificationUri)}
              onCancel={() => void cancel()} disabled={busy() === "cancel"}
            /> : null}
            {accounts.length > 0 && !waiting && phone() ? props.phoneNotifications : null}
            {owner && !phone() ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.account.machine.owner", { name: nameOf(owner) })}</Text> : null}
            <Text testID={id("status")} class={`min-h-4 ${META} ${ended ? "text-muted-foreground" : "text-status-warning"}`}>{line ?? ""}</Text>
            {accounts.length > 0 && !waiting ? (
              <View class="flex-row flex-wrap items-center gap-2">
                <Button size="sm" variant="ghost" testID={id("add")} disabled={busy() !== null} accessibilityLabel={t("settings.account.actions.addAccount")} onPress={() => void start()}>
                  <Icon name="add" class="size-4" />
                  <Text>{t("settings.account.actions.addAccount")}</Text>
                </Button>
                {site ? <Button size="sm" variant="ghost" testID={id("delete-account")} accessibilityLabel={t("settings.account.actions.deleteAccount")} onPress={() => open(`${site}/account/delete/`)}>
                  <Text>{t("settings.account.actions.deleteAccount")}</Text>
                  <Icon name="external-link" class="size-3.5" />
                </Button> : null}
              </View>
            ) : null}
          </View>
        </SettingsSection>
        {accounts.length ? (
          <View class={`${SETTINGS_HELPER_CLASS} flex-row`}>
            <SettingsInlineLink testID={id("machines")} onClick={() => useUIStore.getState().setSettingsPage("remote-instances")}>
              {t("settings.account.machines.settingsLink")}
            </SettingsInlineLink>
          </View>
        ) : null}
      </>
    );
  };
  return (
    <View testID={props.testID} class="min-h-0 flex-1">
      <SettingsPageLayout title={t("settings.page.account.title")} namedBySidebar>
        {content()}
        <If when={signedIn()}>
          {(accounts) => (
            <AccountStorageSection
              testID={id("storage")}
              accounts={accounts()}
              storage={props.storage}
              storageDraft={props.storageDraft}
              enrolmentFlows={props.enrolmentFlows}
              pendingLink={props.pendingLink}
              failureMessage={props.failureMessage}
              onSignOut={props.onStorageSignOut}
              saveArchive={props.saveArchive}
              storageRequestErrorCode={props.storageRequestErrorCode}
              signInsHereToo={props.signInsHereToo}
              extensionRemovals={props.extensionRemovals}
            />
          )}
        </If>
        {dialog}
      </SettingsPageLayout>
    </View>
  );
}
