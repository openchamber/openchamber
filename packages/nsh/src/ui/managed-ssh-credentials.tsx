import { Text, View, effect, signal, untracked } from "nsh";

import type { GitAPI, GitManagedSshCandidate, GitManagedSshCredential, GitManagedSshIntent } from "@/lib/api/types";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Input } from "./input/input";
import { Select } from "./select";
import { SETTINGS_HELPER_CLASS, SettingsCheckboxRow, SettingsStackedField } from "./settings-section";
import { TooltipContent } from "./tooltip";

type RejectionReason = "candidate-expired" | "candidate-changed" | "fingerprint-mismatch" | "candidate-unavailable" | "inventory-full";
type InventoryState = {
  status: "idle" | "loading" | "ready" | "error";
  credentials: GitManagedSshCredential[];
  candidates: GitManagedSshCandidate[];
  truncated: boolean;
  discoveryAttempted: boolean;
  rejection?: RejectionReason;
  imported?: boolean;
};

type StatusTone = "neutral" | "error" | "warning" | "success";
const STATUS_TONE_CLASS = {
  neutral: "",
  error: "text-status-error",
  warning: "text-status-warning",
  success: "text-status-success",
} satisfies Record<StatusTone, string>;

const PASSPHRASE_MAX_LENGTH = 1024;

const initialState = (): InventoryState => ({
  status: "idle", credentials: [], candidates: [], truncated: false, discoveryAttempted: false,
});

export type ManagedSshGit = Pick<GitAPI, "managedSshCredentials">;

export type ManagedSshCredentialsProps = {
  selection: { value: string; onChange: (value: string) => void };
  disabled?: boolean;
  git?: ManagedSshGit;
  testID?: string;
};

export function ManagedSshCredentials(props: ManagedSshCredentialsProps) {
  const state = signal<InventoryState>(initialState());
  const hostSetup = signal(false);
  const confirmedCandidateId = signal("");
  const passphrase = signal("");
  let generation = 0;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const disabled = () => props.disabled ?? false;
  const api = () => props.git?.managedSshCredentials;
  const update = (change: (current: InventoryState) => InventoryState) => state.set(change(untracked(state)));

  effect(() => {
    void props.git;
    const onSelectionChange = props.selection?.onChange;
    const reset = () => {
      generation += 1;
      state.set(initialState());
      hostSetup.set(false);
      confirmedCandidateId.set("");
      passphrase.set("");
    };
    untracked(reset);
    const unsubscribe = subscribeRuntimeEndpointWillChange(() => {
      reset();
      onSelectionChange?.("");
    });
    return () => {
      generation += 1;
      unsubscribe();
    };
  });

  const send = async (intent: GitManagedSshIntent) => {
    const git = props.git;
    const request = git?.managedSshCredentials;
    if (!git || !request || disabled() || state().status === "loading") return;
    const current = ++generation;
    const runtimeKey = getRuntimeKey();
    update((previous) => ({ ...previous, status: "loading", rejection: undefined, imported: false }));
    try {
      const result = await request.call(git, intent);
      if (current !== generation || runtimeKey !== getRuntimeKey()) return;
      const selection = props.selection;
      if (result.status === "unsupported") {
        hostSetup.set(true);
        state.set(initialState());
        return;
      }
      hostSetup.set(false);
      if (result.status === "available") {
        if (selection?.value && !result.credentials.some((credential) => credential.credentialId === selection.value
          && credential.capability.status === "ready")) selection.onChange("");
        confirmedCandidateId.set("");
        state.set({ status: "ready", credentials: result.credentials, candidates: [], truncated: false, discoveryAttempted: false });
        return;
      }
      if (result.status === "discovered") {
        confirmedCandidateId.set("");
        update((previous) => ({ ...previous, status: "ready", candidates: result.candidates, truncated: result.truncated, discoveryAttempted: true }));
        return;
      }
      if (result.status === "rejected") {
        confirmedCandidateId.set("");
        update((previous) => ({ ...previous, status: "ready", rejection: result.reason }));
        return;
      }
      confirmedCandidateId.set("");
      selection?.onChange(result.selectedCredential.credentialId);
      passphrase.set("");
      update((previous) => ({
        ...previous,
        status: "ready",
        credentials: result.credentials,
        candidates: [],
        truncated: false,
        discoveryAttempted: false,
        imported: true,
      }));
    } catch {
      if (current === generation && runtimeKey === getRuntimeKey()) {
        update((previous) => ({ ...previous, status: "error", imported: false }));
      }
    }
  };

  effect(() => {
    void props.git;
    untracked(() => void send({ operation: "inventory" }));
  });

  const credentialReason = (credential: GitManagedSshCredential) => {
    if (credential.capability.status === "ready") return "";
    if (credential.capability.reason === "unreadable") return t("settings.sourceControl.ssh.unreadable");
    if (credential.capability.reason === "fingerprint-mismatch") return t("settings.sourceControl.ssh.changed");
    return t("settings.sourceControl.ssh.unverifiable");
  };
  const candidateReason = (candidate: GitManagedSshCandidate) => {
    if (candidate.capability.status === "ready") return "";
    if (candidate.capability.reason === "unreadable") return t("settings.sourceControl.ssh.unreadable");
    if (candidate.capability.reason === "insecure-permissions") return t("settings.sourceControl.ssh.insecurePermissions");
    return t("settings.sourceControl.ssh.unverifiable");
  };
  const rejectionMessage = () => {
    const rejection = state().rejection;
    if (!rejection) return "";
    if (rejection === "candidate-expired") return t("settings.sourceControl.ssh.candidateExpired");
    if (rejection === "candidate-changed") return t("settings.sourceControl.ssh.candidateChanged");
    if (rejection === "fingerprint-mismatch") return t("settings.sourceControl.ssh.confirmationMismatch");
    if (rejection === "inventory-full") return t("settings.sourceControl.ssh.inventoryFull");
    return t("settings.sourceControl.ssh.candidateUnavailable");
  };
  const describeCredential = (credential: GitManagedSshCredential) =>
    [credential.label, credential.fingerprint, credentialReason(credential)].filter(Boolean).join(" · ");
  const pickerOptions = () => {
    const { credentials } = state();
    const selected = props.selection.value;
    const options = credentials.map((credential) => ({
      value: credential.credentialId,
      title: describeCredential(credential),
      disabled: credential.capability.status !== "ready",
    }));
    if (selected && !options.some(({ value }) => value === selected)) options.push({ value: selected, title: selected, disabled: true });
    return options;
  };
  const controlsDisabled = () => disabled() || state().status === "loading" || !api();
  const statusLine = (): { text: string; tone: StatusTone } | null => {
    const current = state();
    const rejection = rejectionMessage();
    if (rejection) return { text: rejection, tone: "error" };
    if (current.status === "error") return { text: t("settings.sourceControl.ssh.operationFailed"), tone: "error" };
    if (current.status === "loading") return { text: t("settings.sourceControl.transport.loading"), tone: "neutral" };
    if (hostSetup() || !api()) return { text: t("settings.sourceControl.ssh.hostSetup"), tone: "neutral" };
    if (current.truncated) return { text: t("settings.sourceControl.ssh.discoveryTruncated"), tone: "warning" };
    if (current.imported) return { text: t("settings.sourceControl.ssh.imported"), tone: "success" };
    if (current.status === "ready" && current.discoveryAttempted && !current.candidates.length) return { text: t("settings.sourceControl.ssh.discoveredEmpty"), tone: "neutral" };
    if (current.status === "ready" && !current.credentials.length) return { text: t("settings.sourceControl.ssh.empty"), tone: "neutral" };
    return null;
  };

  const confirmLabel = (fingerprint: string) => t("settings.sourceControl.ssh.confirmFingerprint", { fingerprint });

  return (
    <View testID={props.testID} class="flex min-w-0 flex-1 flex-col gap-2">
      <SettingsStackedField
        testID={id("passphrase-field")}
        label={t("settings.sourceControl.ssh.passphrase")}
        info={t("settings.sourceControl.ssh.passphraseHint")}
      >
        <Input
          testID={id("passphrase")}
          masked
          value={passphrase()}
          class="h-8 rounded-md px-3"
          label={t("settings.sourceControl.ssh.passphrase")}
          disabled={controlsDisabled()}
          onChange={(value) => {
            passphrase.set(value.slice(0, PASSPHRASE_MAX_LENGTH));
            confirmedCandidateId.set("");
            update((current) => ({ ...current, candidates: [], discoveryAttempted: false }));
          }}
        />
      </SettingsStackedField>
      <View class="flex min-w-0 flex-row items-center gap-2">
        <Select
          testID={id("picker")}
          options={pickerOptions()}
          value={props.selection.value}
          onValueChange={(value) => props.selection.onChange(value)}
          disabled={disabled() || state().status !== "ready"}
          placeholder={t("settings.sourceControl.ssh.title")}
          label={t("settings.sourceControl.ssh.title")}
          triggerClass="min-w-0 max-w-full"
        />
        {state().status === "idle" || state().status === "error" ? (
          <Button
            testID={id("load")}
            size="sm"
            variant="outline"
            class="shrink-0"
            disabled={controlsDisabled()}
            onPress={() => void send({ operation: "inventory" })}
            label={t("settings.sourceControl.ssh.load")}
          />
        ) : null}
        <Button
          testID={id("discover")}
          size="sm"
          variant="outline"
          class="shrink-0"
          disabled={controlsDisabled()}
          onPress={() => void send({ operation: "discover", passphrase: untracked(passphrase) || undefined })}
          label={t("settings.sourceControl.ssh.discover")}
        />
      </View>
      {state().candidates.length ? (
        <View testID={id("candidates")} class="gap-4">
          {state().candidates.map((candidate, index) => "candidateId" in candidate ? (
            <View testID={id(`candidate-${index}`)} class="gap-2 border-t border-edge pt-3">
              <Text testID={id(`candidate-${index}-label`)} class="text-[13.5px] leading-[1.2] font-normal text-foreground">{candidate.label}</Text>
              <Text testID={id(`candidate-${index}-fingerprint`)} class={cx(SETTINGS_HELPER_CLASS, "break-all")}>{candidate.fingerprint}</Text>
              <SettingsCheckboxRow
                testID={id(`candidate-${index}-confirm`)}
                checked={confirmedCandidateId() === candidate.candidateId}
                onChange={(checked: boolean) => confirmedCandidateId.set(checked ? candidate.candidateId : "")}
                disabled={disabled() || state().status === "loading"}
                class="min-w-0 break-all"
                label={confirmLabel(candidate.fingerprint)}
                ariaLabel={confirmLabel(candidate.fingerprint)}
              />
              <Button
                testID={id(`candidate-${index}-import`)}
                size="sm"
                variant="default"
                class="self-start"
                disabled={disabled() || state().status === "loading" || confirmedCandidateId() !== candidate.candidateId}
                onPress={() => void send({
                  operation: "import",
                  candidateId: candidate.candidateId,
                  expectedFingerprint: candidate.fingerprint,
                  confirmed: true,
                  passphrase: untracked(passphrase) || undefined,
                })}
                label={t("settings.sourceControl.ssh.import")}
              />
            </View>
          ) : (
            <Text testID={id(`candidate-${index}`)} class={SETTINGS_HELPER_CLASS}>
              {[candidate.label, candidateReason(candidate)].filter(Boolean).join(" · ")}
            </Text>
          ))}
        </View>
      ) : null}
      <Text
        testID={id("status")}
        role={statusLine()?.tone === "error" ? "alert" : undefined}
        accessibilityLiveRegion={statusLine()?.tone === "error" ? "assertive" : "polite"}
        tooltip={statusLine()?.text ? <TooltipContent><Text>{statusLine()?.text}</Text></TooltipContent> : undefined}
        class={cx(SETTINGS_HELPER_CLASS, "min-h-[1.125rem] truncate", statusLine() && STATUS_TONE_CLASS[statusLine()!.tone])}
      >
        {statusLine()?.text ?? ""}
      </Text>
    </View>
  );
}
