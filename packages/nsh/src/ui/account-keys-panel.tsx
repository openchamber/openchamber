import { computed, effect, signal, Text, View } from "nsh";

import type { AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";
import type { AccountKeys, AccountStorageBackend, StorageRequestError } from "@/lib/account/storage";
import { problemText } from "@/components/sections/account/storage/keysProblem";

import { t, translate } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { EnrolmentCodePanel, JoinStorage } from "./join-storage";
import { RecoveryKitPanel } from "./recovery-kit-panel";
import { SETTINGS_HELPER_CLASS } from "./settings-section";

export type AccountKeysBackend = Pick<AccountStorageBackend, "beginSetup" | "startEnrolment" | "confirmDraft" | "confirmMatchSeen" | "cancelEnrolment" | "restore">;

export type AccountStorageView = {
  backend: AccountKeysBackend | null;
  keys: AccountKeys[] | null;
  loadFailed: boolean;
  reload: () => Promise<void>;
  apply: (keys: AccountKeys[]) => void;
};

export type EnrolmentFlows = {
  busy: boolean;
  run: <Result>(task: () => Promise<Result>, onError?: (error: StorageRequestError | null) => void) => Promise<Result | null>;
  canScan: boolean;
  scanToJoin: (accountId: string) => Promise<void>;
};

export type AccountKeysPanelProps = {
  prompt: AccountKeysPrompt;
  storage?: AccountStorageView;
  email?: string;
  kit?: string | null;
  onKitChange?: (kit: string | null) => void;
  enrolmentFlows?: EnrolmentFlows;
  failureText?: (error: StorageRequestError | null) => string;
  cancelAccountKeysPrompt?: () => void;
  testID?: string;
};

const NO_STORAGE: AccountStorageView = {
  backend: null,
  keys: null,
  loadFailed: false,
  reload: async () => undefined,
  apply: () => undefined,
};

const READY_STATES = new Set<AccountKeys["keys"]>(["ready", "rotating"]);

export function AccountKeysPanel(props: AccountKeysPanelProps) {
  const ownKit = signal<string | null>(null);
  const kit = () => (props.kit !== undefined ? props.kit : ownKit());
  const setKit = (next: string | null) => {
    ownKit.set(next);
    props.onKitChange?.(next);
  };
  const kitError = signal<string | null>(null);
  const ownBusy = signal(false);
  const storage = () => props.storage ?? NO_STORAGE;
  const keys = () => storage().keys?.find((entry) => entry.accountId === props.prompt.accountId) ?? null;
  const ready = computed(() => {
    const state = keys()?.keys;
    return state !== undefined && READY_STATES.has(state);
  });
  const busy = () => props.enrolmentFlows?.busy ?? ownBusy();
  const run = async <Result,>(task: () => Promise<Result>, onError?: (error: StorageRequestError | null) => void): Promise<Result | null> => {
    if (props.enrolmentFlows) return props.enrolmentFlows.run(task, onError);
    ownBusy.set(true);
    try {
      return await task();
    } catch {
      onError?.(null);
      return null;
    } finally {
      ownBusy.set(false);
    }
  };
  const failure = (error: StorageRequestError | null) => props.failureText?.(error)
    ?? (error ? t("settings.account.storage.toast.failed", { message: error.message || error.code }) : t("settings.account.storage.toast.unreachable"));

  effect(() => {
    if (ready()) props.prompt.finish(true);
  });

  const helper = (content: () => string, dots: boolean) => (
    <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>
      {content()}
      {dots ? <BusyDots /> : null}
    </Text>
  );

  return () => {
    const entry = keys();
    const backend = storage().backend;
    const accountId = props.prompt.accountId;
    if (!entry || !backend || ready()) {
      return storage().loadFailed
        ? helper(() => t("settings.account.storage.offline"), false)
        : helper(() => t("settings.account.storage.checking"), true);
    }

    const currentKit = kit();
    if (entry.draft && currentKit) {
      return (
        <RecoveryKitPanel
          testID={props.testID}
          kit={currentKit}
          kind={entry.draft}
          email={props.email ?? ""}
          busy={busy()}
          error={kitError()}
          onConfirm={(check: string) => void run(async () => {
            kitError.set(null);
            storage().apply((await backend.confirmDraft(accountId, check)).accounts);
            setKit(null);
          }, (error: StorageRequestError | null) => kitError.set(failure(error)))}
          onCancel={() => props.cancelAccountKeysPrompt?.()}
        />
      );
    }

    switch (entry.keys) {
      case "checking":
        return helper(() => t("settings.account.storage.checking"), true);
      case "offline":
        return helper(() => t("settings.account.storage.offline"), false);
      case "needs-setup":
        return (
          <View testID={props.testID} class="flex-row flex-wrap items-center justify-between gap-3">
            <Text class="text-[13.5px] leading-[20px] text-foreground">{t("settings.account.storage.setup.description")}</Text>
            <Button
              testID={props.testID ? `${props.testID}-setup` : undefined}
              size="sm"
              disabled={busy()}
              onPress={() => void run(async () => {
                setKit((await backend.beginSetup(accountId)).kit);
                await storage().reload();
              })}
              label={t("settings.account.storage.setup.action")}
            />
          </View>
        );
      case "needs-enrolment":
        return (
          <JoinStorage
            testID={props.testID}
            keys={entry}
            busy={busy()}
            canScan={props.enrolmentFlows?.canScan ?? false}
            onScan={() => void props.enrolmentFlows?.scanToJoin(accountId)}
            onStartEnrolment={() => void run(async () => {
              await backend.startEnrolment(accountId);
              await storage().reload();
            })}
            onRestore={async (text: string) => (await run(async () => storage().apply((await backend.restore(accountId, text)).accounts))) !== null}
          />
        );
      case "waiting-approval":
        return entry.enrolment ? (
          <EnrolmentCodePanel
            testID={props.testID}
            enrolment={entry.enrolment}
            busy={busy()}
            onMatchSeen={() => void run(async () => storage().apply((await backend.confirmMatchSeen(accountId)).accounts))}
            onCancel={() => void run(async () => storage().apply((await backend.cancelEnrolment(accountId)).accounts))}
          />
        ) : null;
      default:
        return (
          <Text testID={props.testID} class="text-[13.5px] leading-[20px] text-status-warning">
            {problemText(translate, entry.keys)}
          </Text>
        );
    }
  };
}
