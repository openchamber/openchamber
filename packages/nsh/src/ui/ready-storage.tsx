import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { AccountKeys, SyncStatus } from "@/lib/account/storage";

import { Button } from "./button";
import { EnrolmentRequest } from "./enrolment-request";
import type { EnrolmentRequestActions, EnrolmentRequestData } from "./enrolment-request";
import { InvitePanel } from "./invite-panel";
import { SafetyCodeSection } from "./safety-code-section";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsControlGroup, SETTINGS_HELPER_CLASS } from "./settings-section";
import { Spinner } from "./spinner";
import { SyncKinds } from "./sync-kinds";
import type { SyncKindActions } from "./sync-kinds";
import { TooltipContent } from "./tooltip";
import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleTimeString } from "../lib/i18n/intl";

export type ReadyStorageProps = {
  keys: AccountKeys;
  sync: SyncStatus | null;
  busy: boolean;
  requestActions: EnrolmentRequestActions;
  onOpenInvitation: () => void;
  onCloseInvitation: () => void;
  kindActions: SyncKindActions;
  onFirstSync: (choice: "account" | "local") => void;
  onSyncNow: () => void;
  onNewKit: () => void;
  withSync: boolean;
  signInsHereToo?: () => JSX.Element;
  extensionRemovals?: (sync: { readonly enabled: boolean }) => JSX.Element;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function describeSync(sync: SyncStatus | null, needsChoice: boolean) {
  const status = sync?.status;
  if (!status) return { text: t("settings.account.storage.status.notStarted"), style: "text-foreground", busy: false };
  if (needsChoice) return { text: t("settings.account.storage.status.needsChoice"), style: "text-status-warning", busy: false };
  if (status.state === "syncing") return { text: t("settings.account.storage.status.syncing"), style: "text-foreground", busy: true };
  const failed = Object.values(status.namespaces).find((namespace) => namespace.state === "error" && namespace.error)?.error;
  if (failed) return { text: t("settings.account.storage.status.error", { message: failed.message }), style: "text-status-error", busy: false };
  const time = status.lastSyncedAt === null ? null : dateToLocaleTimeString(new Date(status.lastSyncedAt), currentIntlLocale(), { hour: "2-digit", minute: "2-digit" });
  return { text: time === null ? t("settings.account.storage.status.synced") : t("settings.account.storage.status.syncedAt", { time }), style: "text-foreground", busy: false };
}

export function ReadyStorage(props: ReadyStorageProps) {
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const needsChoice = () => Object.values(props.sync?.status?.namespaces ?? {}).some((namespace) => namespace.state === "needs-choice");
  const status = computed(() => describeSync(props.sync, needsChoice()));
  const rotating = () => props.keys.keys === "rotating";
  return (
    <View testID={props.testID} class="flex-col gap-5">
      <If when={props.withSync}>
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <View class={`min-w-0 flex-row items-center gap-1.5 ${LABEL} ${status().style}`}>
            <If when={rotating() || status().busy}>
              <Spinner testID={part("spinner")} class="size-3.5" />
            </If>
            <Text testID={part("status")} class="truncate" tooltip={<TooltipContent><Text>{status().text}</Text></TooltipContent>}>{rotating() ? t("settings.account.storage.rotating") : status().text}</Text>
          </View>
          <Button testID={part("sync-now")} size="sm" variant="ghost" disabled={props.busy || !props.sync?.configured} onPress={() => props.onSyncNow()} label={t("settings.account.storage.syncNow")} />
        </View>
      </If>
      <If when={!props.withSync}>
        <Text class={`${LABEL} text-foreground`}>{t("settings.account.storage.phone.role")}</Text>
      </If>
      <If when={props.withSync && needsChoice()}>
        <View testID={part("first-choice")} class="gap-2 rounded-[6px] bg-status-info-background p-3">
          <Text class={`${LABEL} text-foreground`}>{t("settings.account.storage.firstSync.title")}</Text>
          <Text class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.firstSync.description")}</Text>
          <View class="flex-row flex-wrap gap-2">
            <Button testID={part("choose-account")} size="sm" disabled={props.busy} onPress={() => props.onFirstSync("account")} label={t("settings.account.storage.firstSync.account")} />
            <Button testID={part("choose-local")} size="sm" variant="outline" disabled={props.busy} onPress={() => props.onFirstSync("local")} label={t("settings.account.storage.firstSync.local")} />
          </View>
        </View>
      </If>
      <If when={props.keys.pendingEnrolments.length > 0}>
        <SettingsControlGroup title={t("settings.account.storage.requests.title")}>
          <View class="gap-2">
            <Each of={props.keys.pendingEnrolments} key={(request: EnrolmentRequestData) => request.id}>
              {(request) => <EnrolmentRequest request={request()} busy={props.busy} actions={props.requestActions} />}
            </Each>
          </View>
        </SettingsControlGroup>
      </If>
      <If when={props.withSync ? props.sync : null}>
        {(sync) => <SyncKinds sync={sync()} busy={props.busy} actions={props.kindActions} />}
      </If>
      <If when={props.withSync}>
        {props.signInsHereToo?.()}
        {props.extensionRemovals?.({ get enabled() { return props.sync?.configured ?? false; } })}
      </If>
      <If when={props.keys.safetyCode}>
        {(code) => <SafetyCodeSection code={code()} accountId={props.keys.accountId} root={props.keys.safetyRoot ?? null} />}
      </If>
      <InvitePanel invitation={props.keys.invitation ?? null} busy={props.busy} onOpen={() => props.onOpenInvitation()} onClose={() => props.onCloseInvitation()} />
      <If when={props.withSync}>
        <View class="flex-row items-center gap-1.5">
          <Button testID={part("new-kit")} size="sm" variant="ghost" disabled={props.busy || props.keys.keys !== "ready"} onPress={() => props.onNewKit()} label={t("settings.account.storage.newKit")} />
          <SettingsInfoHint>{t("settings.account.storage.newKit.info")}</SettingsInfoHint>
        </View>
      </If>
    </View>
  );
}
