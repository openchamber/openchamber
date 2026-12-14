import { signal, Text, View } from "nsh";

import type { EnrolmentRequestActions } from "@/components/sections/account/storage/EnrolmentRequest";
import { problemText } from "@/components/sections/account/storage/keysProblem";
import type { AccountStorageView } from "@/hooks/useAccountStorage";
import type { useEnrolmentFlows } from "@/hooks/useEnrolmentFlows";
import type { usePendingAccountLink } from "@/hooks/usePendingAccountLink";
import type { AccountSummary } from "@/lib/account/status";
import type { StorageRequestError } from "@/lib/account/storage";
import { kindLabel } from "@/lib/account/syncKinds";

import { t, translate } from "../lib/i18n";
import { AccountExportSection } from "./account-export-section";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { EnrolmentCodePanel, JoinStorage } from "./join-storage";
import { LinkPrompt } from "./link-prompt";
import { PlanConflictDialog } from "./plan-conflict-dialog";
import { ReadyStorage } from "./ready-storage";
import { RecoveryKitPanel } from "./recovery-kit-panel";
import { SettingsSection } from "./settings-section";
import { toast } from "./toast";

export type AccountStorageSectionProps = {
  accounts: AccountSummary[];
  storage?: AccountStorageView;
  storageDraft?: readonly [string | null, (kit: string | null) => void];
  enrolmentFlows?: ReturnType<typeof useEnrolmentFlows>;
  pendingLink?: ReturnType<typeof usePendingAccountLink>;
  failureMessage?: (error: StorageRequestError | null) => string;
  onSignOut?: (accountId: string) => Promise<void>;
  testID?: string;
};

const HELPER = "text-[12px] leading-[17px] text-muted-foreground";
const LABEL = "text-[13.5px] leading-[20px]";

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
    return props.offline
      ? <Text testID={props.testID} class={HELPER}>{t("settings.account.storage.offline")}</Text>
      : <Text testID={props.testID} class={HELPER}>{t("settings.account.storage.checking")}<BusyDots /></Text>;
  }

  return () => {
    const storage = props.storage;
    const backend = storage?.backend;
    const keys = storage?.keys?.find((entry) => entry.syncs);
    const account = props.accounts.find((entry) => entry.id === keys?.accountId) ?? props.accounts[0];
    const title = t("settings.account.section.sync");
    const info = t("settings.account.storage.info");
    if (!storage || !keys || !account || !backend) {
      return <SettingsSection title={title} info={info}><Status testID={id("status")} offline={storage?.loadFailed ?? false} /></SettingsSection>;
    }

    const accountId = keys.accountId;
    const flows = props.enrolmentFlows;
    const busy = flows?.busy ?? localBusy();
    const pendingLink = props.pendingLink;
    const draft = props.storageDraft;
    const kit = draft ? draft[0] : localKit();
    const setKit = draft ? draft[1] : localKit.set;
    const begin = (kind: "setup" | "new-kit") => run(async () => {
      kitError.set(null);
      const answer = kind === "setup" ? await backend.beginSetup(accountId) : await backend.beginNewKit(accountId);
      setKit(answer.kit);
      await storage.reload();
    });
    const retire = async (namespace: string, retired: boolean) => {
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
      await run(async () => { await backend.setRetired(namespace, retired); await storage.reload(); });
    };

    const body = () => {
      if (keys.draft && kit) {
        return (
          <RecoveryKitPanel
            kit={kit}
            kind={keys.draft}
            email={account.email}
            busy={busy}
            error={kitError()}
            onConfirm={(check: string) => void run(async () => {
              kitError.set(null);
              storage.apply((await backend.confirmDraft(accountId, check)).accounts);
              setKit(null);
            }, (error) => kitError.set(failureMessage(error)))}
            onCancel={() => void run(async () => {
              storage.apply((await backend.discardDraft(accountId)).accounts);
              setKit(null);
            })}
          />
        );
      }
      switch (keys.keys) {
        case "checking":
        case "offline":
          return <Status testID={id("status")} offline={keys.keys === "offline"} />;
        case "needs-setup":
          return (
            <View class="flex-row flex-wrap items-center justify-between gap-3">
              <Text class={`${LABEL} text-foreground`}>{t("settings.account.storage.setup.description")}</Text>
              <Button testID={id("setup")} size="sm" disabled={busy} onPress={() => void begin("setup")} label={t("settings.account.storage.setup.action")} />
            </View>
          );
        case "needs-enrolment":
          return (
            <JoinStorage
              keys={keys}
              busy={busy}
              canScan={flows?.canScan ?? false}
              onScan={() => void flows?.scanToJoin(accountId)}
              onStartEnrolment={() => void run(async () => { await backend.startEnrolment(accountId); await storage.reload(); })}
              onRestore={async (text: string) => {
                const restored = await run(async () => storage.apply((await backend.restore(accountId, text)).accounts));
                if (restored === null) return false;
                toast.success(t("settings.account.storage.toast.restored"));
                return true;
              }}
            />
          );
        case "waiting-approval":
          return keys.enrolment ? (
            <EnrolmentCodePanel
              enrolment={keys.enrolment}
              busy={busy}
              onMatchSeen={() => void run(async () => storage.apply((await backend.confirmMatchSeen(accountId)).accounts))}
              onCancel={() => void run(async () => storage.apply((await backend.cancelEnrolment(accountId)).accounts))}
            />
          ) : null;
        case "ready":
        case "rotating":
          return (
            <ReadyStorage
              keys={keys}
              sync={storage.sync}
              busy={busy}
              requestActions={flows?.requestActions ?? noRequests}
              onOpenInvitation={() => void run(async () => storage.apply((await backend.openInvitation(accountId)).accounts))}
              onCloseInvitation={() => void run(async () => storage.apply((await backend.closeInvitation(accountId)).accounts))}
              kindActions={{
                onToggle: (namespace: string, enabled: boolean) => void run(async () => { await backend.setKind(namespace, enabled); await storage.reload(); }),
                onConfirmDeletes: (namespace: string, token: string) => void run(async () => { await backend.confirmDeletes(namespace, token); await backend.syncNow(); await storage.reload(); }),
                onRetire: (namespace: string, retired: boolean) => void retire(namespace, retired),
                onResolve: (_namespace: string, key: string, title: string) => conflict.set({ key, title }),
              }}
              onFirstSync={(choice: "account" | "local") => void run(async () => { await backend.chooseFirstSync(choice); await storage.reload(); })}
              onSyncNow={() => void run(async () => { await backend.syncNow(); await storage.reload(); })}
              onNewKit={() => void begin("new-kit")}
              withSync={backend.kind === "server"}
            />
          );
        default:
          return (
            <View class="gap-2 items-start">
              <Text testID={id("status")} class={`${LABEL} text-status-warning`}>{problemText(translate, keys.keys)}</Text>
              {keys.keys === "incarnation-changed" ? (
                <Button testID={id("rejoin")} size="sm" disabled={busy} onPress={() => void run(async () => storage.apply((await backend.rejoin(accountId)).accounts))} label={t("settings.account.storage.rejoin")} />
              ) : null}
              {keys.keys === "keys-unreadable" ? (
                <Button testID={id("sign-out")} size="sm" variant="outline" disabled={busy} onPress={() => void run(async () => { await props.onSignOut?.(accountId); })} label={t("settings.account.storage.signOut")} />
              ) : null}
            </View>
          );
      }
    };

    return (
      <>
        <SettingsSection title={title} info={info} settingsItem="account.sync">
          <View class="gap-3">
            {pendingLink?.link ? (
              <LinkPrompt
                link={pendingLink.link}
                keys={keys}
                busy={busy}
                checkCode={async (enrolmentId: string, code: string) => (await backend.checkCode(accountId, enrolmentId, code)).check}
                onConfirm={(link: NonNullable<typeof pendingLink.link>) => { pendingLink.dismiss(); void flows?.followLink(accountId, link); }}
                onDismiss={pendingLink.dismiss}
              />
            ) : null}
            {body()}
            {props.accounts.some((entry) => entry.id !== accountId) ? (
              <Text testID={id("other-account")} class={HELPER}>{t("settings.account.storage.otherAccount", { email: account.email })}</Text>
            ) : null}
          </View>
        </SettingsSection>
        {backend.kind === "server" && storage.sync?.policy.accountSync && (keys.keys === "ready" || keys.keys === "rotating") ? (
          <AccountExportSection backend={backend} secretsAllowed={storage.sync.policy.accountSyncSecrets} />
        ) : null}
        {dialog}
        <PlanConflictDialog backend={backend} target={conflict()} onClose={() => { conflict.set(null); void storage.reload(); }} />
      </>
    );
  };
}
