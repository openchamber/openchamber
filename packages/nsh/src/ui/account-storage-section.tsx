import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { EnrolmentRequestActions } from "@/components/sections/account/storage/EnrolmentRequest";
import { problemText } from "@/components/sections/account/storage/keysProblem";
import type { AccountStorageView } from "@/hooks/useAccountStorage";
import type { useEnrolmentFlows } from "@/hooks/useEnrolmentFlows";
import type { usePendingAccountLink } from "@/hooks/usePendingAccountLink";
import type { AccountSummary } from "@/lib/account/status";
import type { StorageRequestError } from "@/lib/account/storage";
import { kindLabel } from "@/lib/account/syncKinds";

import { t, translate } from "../lib/i18n";
import { AccountExportSection, type AccountExportSectionProps } from "./account-export-section";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { EnrolmentCodePanel, JoinStorage } from "./join-storage";
import { LinkPrompt } from "./link-prompt";
import { PlanConflictDialog } from "./plan-conflict-dialog";
import { ReadyStorage } from "./ready-storage";
import type { ReadyStorageProps } from "./ready-storage";
import { RecoveryKitPanel } from "./recovery-kit-panel";
import { SettingsSection, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";

export type AccountStorageSectionProps = {
  accounts: AccountSummary[];
  storage?: AccountStorageView;
  storageDraft?: readonly [string | null, (kit: string | null) => void];
  enrolmentFlows?: ReturnType<typeof useEnrolmentFlows>;
  pendingLink?: ReturnType<typeof usePendingAccountLink>;
  failureMessage?: (error: StorageRequestError | null) => string;
  onSignOut?: (accountId: string) => Promise<void>;
  signInsHereToo?: () => JSX.Element;
  extensionRemovals?: ReadyStorageProps["extensionRemovals"];
  testID?: string;
} & Pick<AccountExportSectionProps, "saveArchive" | "storageRequestErrorCode">;

type PendingLink = NonNullable<ReturnType<typeof usePendingAccountLink>["link"]>;

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const noRequests: EnrolmentRequestActions = {
  onApprove: async () => null,
  onDeny: () => {},
  onStartMatch: () => {},
  onConfirmMatch: () => {},
  onScan: null,
};

export function AccountStorageSection(props: AccountStorageSectionProps) {
  const localKit = signal<string | null>(null);
  const localBusy = signal(false);
  const kitError = signal<string | null>(null);
  const conflict = signal<{ key: string; title: string } | null>(null);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const { confirm: askConfirm, dialog } = useConfirmDialog({ get cancel() { return t("dialog.common.actions.cancel"); } }, id("retire"));
  const failureMessage = (error: StorageRequestError | null) =>
    props.failureMessage?.(error) ?? t("settings.account.storage.toast.unreachable");

  const run: ReturnType<typeof useEnrolmentFlows>["run"] = async (task, onError) => {
    if (props.enrolmentFlows) return props.enrolmentFlows.run(task, onError);
    if (localBusy()) return null;
    localBusy.set(true);
    try {
      return await task();
    } catch {
      if (onError) onError(null);
      else toast.error(failureMessage(null));
      return null;
    } finally {
      localBusy.set(false);
    }
  };

  function Status(props: { offline: boolean; testID?: string }) {
    return () => props.offline
      ? <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.offline")}</Text>
      : <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.checking")}<BusyDots /></Text>;
  }

  const busy = () => props.enrolmentFlows?.busy ?? localBusy();
  const kit = () => props.storageDraft ? props.storageDraft[0] : localKit();
  const setKit = (next: string | null) => { if (props.storageDraft) props.storageDraft[1](next); else localKit.set(next); };
  const loaded = computed(() => {
    const storage = props.storage;
    const backend = storage?.backend;
    const keys = storage?.keys?.find((entry) => entry.syncs);
    const account = props.accounts.find((entry) => entry.id === keys?.accountId) ?? props.accounts[0];
    return storage && backend && keys && account ? { storage, backend, keys, account, accountId: keys.accountId } : null;
  });
  type Loaded = NonNullable<ReturnType<typeof loaded>>;
  const act = (task: (at: Loaded) => Promise<void>, onError?: (error: StorageRequestError | null) => void) => {
    const at = loaded();
    if (at) void run(() => task(at), onError);
  };
  const begin = (kind: "setup" | "new-kit") => act(async ({ backend, storage, accountId }) => {
    kitError.set(null);
    const answer = kind === "setup" ? await backend.beginSetup(accountId) : await backend.beginNewKit(accountId);
    setKit(answer.kit);
    await storage.reload();
  });
  const retire = async (namespace: string, retired: boolean) => {
    const at = loaded();
    if (!at) return;
    if (retired) {
      const kind = kindLabel(translate, namespace);
      const confirmed = await askConfirm({
        title: t("settings.account.storage.kind.remove.title", { kind }),
        message: t("settings.account.storage.kind.remove.message", { kind }),
        action: t("settings.account.storage.kind.remove.action"),
        destructive: true,
      });
      if (!confirmed) return;
    }
    await run(async () => { await at.backend.setRetired(namespace, retired); await at.storage.reload(); });
  };
  const restore = async (text: string) => {
    const at = loaded();
    if (!at) return false;
    const restored = await run(async () => {
      at.storage.apply((await at.backend.restore(at.accountId, text)).accounts);
      return true;
    });
    if (!restored) return false;
    toast.success(t("settings.account.storage.toast.restored"));
    return true;
  };

  const view = computed(() => {
    const keys = loaded()?.keys;
    if (!keys) return null;
    if (keys.draft && kit()) return "kit";
    switch (keys.keys) {
      case "checking":
      case "offline":
        return "status";
      case "needs-setup":
      case "needs-enrolment":
      case "waiting-approval":
        return keys.keys;
      case "ready":
      case "rotating":
        return "ready";
      default:
        return "problem";
    }
  });
  const draft = () => {
    const kind = loaded()?.keys.draft;
    const text = kit();
    return kind && text ? { kind, kit: text } : null;
  };

  return (
    <>
      <If when={!loaded()}>
        <SettingsSection title={t("settings.account.section.sync")} info={t("settings.account.storage.info")}>
          <Status testID={id("status")} offline={props.storage?.loadFailed ?? false} />
        </SettingsSection>
      </If>
      <If when={loaded()}>
        {(at) => (
          <>
            <SettingsSection title={t("settings.account.section.sync")} info={t("settings.account.storage.info")} settingsItem="account.sync">
              <View class="gap-3">
                <If when={props.pendingLink?.link}>
                  {(link) => (
                    <LinkPrompt
                      link={link()}
                      keys={at().keys}
                      busy={busy()}
                      checkCode={async (enrolmentId: string, code: string) => (await at().backend.checkCode(at().accountId, enrolmentId, code)).check}
                      onConfirm={(confirmed: PendingLink) => {
                        const { accountId } = at();
                        const flows = props.enrolmentFlows;
                        props.pendingLink?.dismiss();
                        void flows?.followLink(accountId, confirmed);
                      }}
                      onDismiss={() => props.pendingLink?.dismiss()}
                    />
                  )}
                </If>
                <If when={draft()}>
                  {(shown) => (
                    <RecoveryKitPanel
                      testID={id("kit")}
                      kit={shown().kit}
                      kind={shown().kind}
                      email={at().account.email}
                      busy={busy()}
                      error={kitError()}
                      onConfirm={(check: string) => act(async ({ backend, storage, accountId }) => {
                        kitError.set(null);
                        storage.apply((await backend.confirmDraft(accountId, check)).accounts);
                        setKit(null);
                      }, (error) => kitError.set(failureMessage(error)))}
                      onCancel={() => act(async ({ backend, storage, accountId }) => {
                        storage.apply((await backend.discardDraft(accountId)).accounts);
                        setKit(null);
                      })}
                    />
                  )}
                </If>
                <If when={view() === "status"}>
                  <Status testID={id("status")} offline={at().keys.keys === "offline"} />
                </If>
                <If when={view() === "needs-setup"}>
                  <View class="flex-row flex-wrap items-center justify-between gap-3">
                    <Text class={`min-w-0 max-w-full shrink ${LABEL} text-foreground`}>{t("settings.account.storage.setup.description")}</Text>
                    <Button testID={id("setup")} size="sm" disabled={busy()} onPress={() => begin("setup")} label={t("settings.account.storage.setup.action")} />
                  </View>
                </If>
                <If when={view() === "needs-enrolment"}>
                  <JoinStorage
                    testID={id("join")}
                    keys={at().keys}
                    busy={busy()}
                    canScan={props.enrolmentFlows?.canScan ?? false}
                    onScan={() => void props.enrolmentFlows?.scanToJoin(at().accountId)}
                    onStartEnrolment={() => act(async ({ backend, storage, accountId }) => { await backend.startEnrolment(accountId); await storage.reload(); })}
                    onRestore={restore}
                  />
                </If>
                <If when={view() === "waiting-approval" ? at().keys.enrolment : null}>
                  {(enrolment) => (
                    <EnrolmentCodePanel
                      enrolment={enrolment()}
                      busy={busy()}
                      onMatchSeen={() => act(async ({ backend, storage, accountId }) => storage.apply((await backend.confirmMatchSeen(accountId)).accounts))}
                      onCancel={() => act(async ({ backend, storage, accountId }) => storage.apply((await backend.cancelEnrolment(accountId)).accounts))}
                    />
                  )}
                </If>
                <If when={view() === "ready"}>
                  <ReadyStorage
                    keys={at().keys}
                    sync={at().storage.sync}
                    busy={busy()}
                    requestActions={props.enrolmentFlows?.requestActions ?? noRequests}
                    onOpenInvitation={() => act(async ({ backend, storage, accountId }) => storage.apply((await backend.openInvitation(accountId)).accounts))}
                    onCloseInvitation={() => act(async ({ backend, storage, accountId }) => storage.apply((await backend.closeInvitation(accountId)).accounts))}
                    kindActions={{
                      onToggle: (namespace: string, enabled: boolean) => act(async ({ backend, storage }) => { await backend.setKind(namespace, enabled); await storage.reload(); }),
                      onConfirmDeletes: (namespace: string, token: string) => act(async ({ backend, storage }) => { await backend.confirmDeletes(namespace, token); await backend.syncNow(); await storage.reload(); }),
                      onRetire: (namespace: string, retired: boolean) => void retire(namespace, retired),
                      onResolve: (_namespace: string, key: string, title: string) => conflict.set({ key, title }),
                    }}
                    onFirstSync={(choice: "account" | "local") => act(async ({ backend, storage }) => { await backend.chooseFirstSync(choice); await storage.reload(); })}
                    onSyncNow={() => act(async ({ backend, storage }) => { await backend.syncNow(); await storage.reload(); })}
                    onNewKit={() => begin("new-kit")}
                    withSync={at().backend.kind === "server"}
                    signInsHereToo={props.signInsHereToo}
                    extensionRemovals={props.extensionRemovals}
                  />
                </If>
                <If when={view() === "problem"}>
                  <View class="gap-2 items-start">
                    <Text testID={id("status")} class={`${LABEL} text-status-warning`}>{problemText(translate, at().keys.keys)}</Text>
                    <If when={at().keys.keys === "incarnation-changed"}>
                      <Button testID={id("rejoin")} size="sm" disabled={busy()} onPress={() => act(async ({ backend, storage, accountId }) => storage.apply((await backend.rejoin(accountId)).accounts))} label={t("settings.account.storage.rejoin")} />
                    </If>
                    <If when={at().keys.keys === "keys-unreadable"}>
                      <Button testID={id("sign-out")} size="sm" variant="outline" disabled={busy()} onPress={() => act(async ({ accountId }) => { await props.onSignOut?.(accountId); })} label={t("settings.account.storage.signOut")} />
                    </If>
                  </View>
                </If>
                <If when={props.accounts.some((entry) => entry.id !== at().accountId)}>
                  <Text testID={id("other-account")} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.otherAccount", { email: at().account.email })}</Text>
                </If>
              </View>
            </SettingsSection>
            <If when={at().backend.kind === "server" && (at().keys.keys === "ready" || at().keys.keys === "rotating") ? at().storage.sync?.policy : null}>
              {(policy) => (
                <If when={policy().accountSync}>
                  <AccountExportSection
                    backend={at().backend}
                    secretsAllowed={policy().accountSyncSecrets}
                    saveArchive={props.saveArchive}
                    storageRequestErrorCode={props.storageRequestErrorCode}
                  />
                </If>
              )}
            </If>
            <PlanConflictDialog backend={at().backend} target={conflict()} onClose={() => { conflict.set(null); void at().storage.reload(); }} />
          </>
        )}
      </If>
      {dialog}
    </>
  );
}
