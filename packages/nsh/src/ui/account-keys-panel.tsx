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
const PANEL_STATES = new Set<AccountKeys["keys"]>(["checking", "offline", "needs-setup", "needs-enrolment", "waiting-approval", "ready", "rotating"]);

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

  const loaded = computed(() => {
    const view = storage();
    const entry = keys();
    return entry && view.backend && !ready() ? { storage: view, backend: view.backend, entry, accountId: entry.accountId } : null;
  });
  type Loaded = NonNullable<ReturnType<typeof loaded>>;
  const act = (task: (at: Loaded) => Promise<void>, onError?: (error: StorageRequestError | null) => void) => {
    const at = loaded();
    if (at) void run(() => task(at), onError);
  };
  const restore = async (text: string) => {
    const at = loaded();
    if (!at) return false;
    const restored = await run(async () => {
      at.storage.apply((await at.backend.restore(at.accountId, text)).accounts);
      return true;
    });
    return restored === true;
  };
  const draft = () => {
    const kind = loaded()?.entry.draft;
    const text = kit();
    return kind && text ? { kind, kit: text } : null;
  };
  const state = computed(() => draft() ? "kit" : loaded()?.entry.keys ?? null);
  const checking = () => state() === "checking" || (!loaded() && !storage().loadFailed);
  const offline = () => state() === "offline" || (!loaded() && storage().loadFailed);
  const problem = () => {
    const current = state();
    return current && current !== "kit" && !PANEL_STATES.has(current) ? problemText(translate, current) : null;
  };

  return (
    <>
      <If when={checking()}>
        <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.checking")}<BusyDots /></Text>
      </If>
      <If when={offline()}>
        <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.offline")}</Text>
      </If>
      <If when={draft()}>
        {(shown) => (
          <RecoveryKitPanel
            testID={props.testID}
            kit={shown().kit}
            kind={shown().kind}
            email={props.email ?? ""}
            busy={busy()}
            error={kitError()}
            onConfirm={(check: string) => act(async (at) => {
              kitError.set(null);
              at.storage.apply((await at.backend.confirmDraft(at.accountId, check)).accounts);
              setKit(null);
            }, (error) => kitError.set(failure(error)))}
            onCancel={() => props.cancelAccountKeysPrompt?.()}
          />
        )}
      </If>
      <If when={state() === "needs-setup"}>
        <View testID={props.testID} class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="min-w-0 max-w-full shrink text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("settings.account.storage.setup.description")}</Text>
          <Button
            testID={props.testID ? `${props.testID}-setup` : undefined}
            size="sm"
            disabled={busy()}
            onPress={() => act(async (at) => {
              setKit((await at.backend.beginSetup(at.accountId)).kit);
              await at.storage.reload();
            })}
            label={t("settings.account.storage.setup.action")}
          />
        </View>
      </If>
      <If when={state() === "needs-enrolment" ? loaded()?.entry : null}>
        {(entry) => (
          <JoinStorage
            testID={props.testID}
            keys={entry()}
            busy={busy()}
            canScan={props.enrolmentFlows?.canScan ?? false}
            onScan={() => void props.enrolmentFlows?.scanToJoin(props.prompt.accountId)}
            onStartEnrolment={() => act(async (at) => {
              await at.backend.startEnrolment(at.accountId);
              await at.storage.reload();
            })}
            onRestore={restore}
          />
        )}
      </If>
      <If when={state() === "waiting-approval" ? loaded()?.entry.enrolment : null}>
        {(enrolment) => (
          <EnrolmentCodePanel
            testID={props.testID}
            enrolment={enrolment()}
            busy={busy()}
            onMatchSeen={() => act(async (at) => at.storage.apply((await at.backend.confirmMatchSeen(at.accountId)).accounts))}
            onCancel={() => act(async (at) => at.storage.apply((await at.backend.cancelEnrolment(at.accountId)).accounts))}
          />
        )}
      </If>
      <If when={problem()}>
        {(text) => <Text testID={props.testID} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">{text()}</Text>}
      </If>
    </>
  );
}
