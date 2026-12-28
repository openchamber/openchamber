import { Text, View, computed, effect, signal, untracked } from "nsh";

import type { DesktopSettings } from "@/lib/desktop";
import { loadDesktopSettings as loadSavedDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { getRuntimeApiBaseUrl } from "@/lib/runtime-switch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Input } from "./input/input";
import { SettingsCheckboxRow, SettingsSection, SettingsStackedField } from "./settings-section";

export type DesktopRestartPatch = Partial<Pick<DesktopSettings,
  "desktopLanAccessEnabled" | "desktopUiPassword" | "desktopMacMenuBarEnabled" | "desktopLinuxNativeFrame"
>>;

export type DesktopNetworkSettingsProps = {
  isLocalDesktop?: boolean;
  loadDesktopSettings?: () => Promise<DesktopSettings | null>;
  getDesktopLanAddress?: () => Promise<string | null>;
  restartDesktopApp?: () => Promise<boolean>;
  networkAccessBlocked?: boolean;
  setRestartDraft?: (owner: "network", patch: DesktopRestartPatch | null, blocked: boolean) => void;
  hasPendingRestart?: boolean;
  saveDesktopRestartDrafts?: () => Promise<boolean>;
  testID?: string;
};

const noLanAddress = async (): Promise<string | null> => null;
const noRestart = async (): Promise<boolean> => false;

const portOf = (url: string): number | null => {
  try {
    const parsed = Number(new URL(url).port);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
};

export function DesktopNetworkSettings(props: DesktopNetworkSettingsProps) {
  const savedValue = signal(false);
  const draftValue = signal(false);
  const hasSavedPassword = signal(false);
  const draftPassword = signal("");
  const removePassword = signal(false);
  const lanAccessActive = signal(false);
  const lanAccessBlockedReason = signal<string | null>(null);
  const isLoading = signal(true);
  const isSaving = signal(false);
  const error = signal<string | null>(null);
  const lanAddress = signal<string | null>(null);
  const ownDraft = signal<DesktopRestartPatch | null>(null);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const isLocalDesktop = () => props.isLocalDesktop === true;

  const setRestartDraft = (patch: DesktopRestartPatch | null, blocked: boolean) => {
    ownDraft.set(patch);
    props.setRestartDraft?.("network", patch, blocked);
  };
  const saveDrafts = async (): Promise<boolean> => {
    if (props.saveDesktopRestartDrafts) return props.saveDesktopRestartDrafts();
    const patch = untracked(ownDraft);
    if (!patch) return false;
    return (await updateDesktopSettings(patch)).ok;
  };

  effect(() => {
    if (!isLocalDesktop()) {
      isLoading.set(false);
      return;
    }
    let cancelled = false;
    const load = props.loadDesktopSettings ?? loadSavedDesktopSettings;
    untracked(() => void (async () => {
      try {
        const data = await load();
        if (!data) {
          throw new Error(t("settings.openchamber.desktopNetwork.error.loadFailed"));
        }
        if (cancelled) {
          return;
        }
        const enabled = data.desktopLanAccessEnabled === true;
        savedValue.set(enabled);
        draftValue.set(enabled);
        hasSavedPassword.set(data.hasDesktopUiPassword === true);
        draftPassword.set("");
        removePassword.set(false);
        lanAccessActive.set(data.desktopLanAccessActive === true);
        lanAccessBlockedReason.set(data.desktopLanAccessBlockedReason ?? null);
        error.set(null);
      } catch (cause) {
        if (!cancelled) {
          error.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.loadFailed"));
        }
      } finally {
        if (!cancelled) {
          isLoading.set(false);
        }
      }
    })());
    return () => {
      cancelled = true;
    };
  });

  effect(() => {
    if (!isLocalDesktop() || !draftValue()) {
      lanAddress.set(null);
      return;
    }
    let cancelled = false;
    const read = props.getDesktopLanAddress ?? noLanAddress;
    untracked(() => void (async () => {
      const address = await read();
      if (!cancelled) {
        lanAddress.set(address);
      }
    })());
    return () => {
      cancelled = true;
    };
  });

  const nextPassword = computed(() => draftPassword().trim());
  const passwordDirty = computed(() => nextPassword().length > 0 || removePassword());
  const isDirty = computed(() => draftValue() !== savedValue() || passwordDirty());
  const currentPort = portOf(getRuntimeApiBaseUrl());
  const lanUrl = computed(() => (draftValue() && lanAccessActive() && lanAddress() && currentPort ? `http://${lanAddress()}:${currentPort}` : null));
  const passwordWillBeSet = computed(() => nextPassword().length > 0 || (hasSavedPassword() && !removePassword()));
  const lanRequiresPassword = computed(() => draftValue() && !passwordWillBeSet());
  const lanBlockedByMissingPassword = computed(() => savedValue() && !lanAccessActive() && lanAccessBlockedReason() === "missing-password");
  const lanBlockedByEnterprise = computed(() => props.networkAccessBlocked === true || lanAccessBlockedReason() === "enterprise-mode");
  const hasPendingRestart = () => props.hasPendingRestart ?? ownDraft() !== null;
  const saveDisabled = () => isLoading() || isSaving() || !hasPendingRestart() || lanRequiresPassword();

  effect(() => {
    const requires = lanRequiresPassword();
    let draft: DesktopRestartPatch | null = null;
    if (isDirty() && !requires) {
      draft = {};
      if (draftValue() !== savedValue()) draft.desktopLanAccessEnabled = draftValue();
      if (nextPassword()) draft.desktopUiPassword = nextPassword();
      else if (removePassword()) draft.desktopUiPassword = "";
    }
    const next = draft;
    untracked(() => setRestartDraft(next, requires));
  });
  effect(() => () => untracked(() => setRestartDraft(null, false)));

  const handlePasswordChange = (value: string) => {
    draftPassword.set(value);
    if (value.trim()) {
      removePassword.set(false);
    }
  };

  const handleRemovePassword = () => {
    draftPassword.set("");
    removePassword.set(true);
    draftValue.set(false);
  };

  const handleSaveAndRestart = async () => {
    isSaving.set(true);
    error.set(null);
    const savedDraft = untracked(draftValue);
    const savedPassword = untracked(nextPassword);
    const removed = untracked(removePassword);
    try {
      if (!await saveDrafts()) {
        throw new Error(t("settings.openchamber.desktopNetwork.error.saveFailed"));
      }
      savedValue.set(savedDraft);
      if (savedPassword) {
        hasSavedPassword.set(true);
      } else if (removed) {
        hasSavedPassword.set(false);
      }
      draftPassword.set("");
      removePassword.set(false);
      const restarted = await (props.restartDesktopApp ?? noRestart)();
      if (!restarted) {
        throw new Error(t("settings.openchamber.desktopNetwork.error.savedRestartFailed"));
      }
    } catch (cause) {
      error.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.saveFailed"));
      isSaving.set(false);
    }
  };

  return (
    <If when={isLocalDesktop()}>
      <SettingsSection testID={props.testID} title={t("settings.layout.general.network.title")} contentClass="gap-4">
        <SettingsStackedField
          testID={id("password-field")}
          settingsItem="sessions.desktop-ui-password"
          label={t("settings.openchamber.desktopPassword.field.password")}
          info={t("settings.openchamber.desktopPassword.field.passwordDescription")}
        >
          <Input
            testID={id("password")}
            class="h-8 min-w-0 flex-1"
            value={draftPassword()}
            onChange={handlePasswordChange}
            label={t("settings.openchamber.desktopPassword.field.password")}
            placeholder={t(hasSavedPassword() && !removePassword()
              ? "settings.openchamber.desktopPassword.field.passwordSetPlaceholder"
              : "settings.openchamber.desktopPassword.field.passwordPlaceholder")}
            disabled={isLoading() || isSaving()}
            invalid={lanRequiresPassword()}
          />
          {hasSavedPassword() && !removePassword() ? (
            <Button
              testID={id("remove-password")}
              variant="ghost"
              size="xs"
              onPress={handleRemovePassword}
              disabled={isLoading() || isSaving()}
              class="shrink-0 !font-normal"
              label={t("settings.openchamber.desktopPassword.actions.removePassword")}
            />
          ) : null}
        </SettingsStackedField>

        <SettingsCheckboxRow
          testID={id("lan-access")}
          settingsItem="sessions.desktop-lan-access"
          checked={draftValue() && !lanBlockedByEnterprise()}
          onChange={(checked: boolean) => draftValue.set(checked)}
          disabled={isLoading() || lanBlockedByEnterprise()} busy={isSaving()}
          label={t("settings.openchamber.desktopNetwork.field.allowLanAccess")}
          info={t("settings.openchamber.desktopNetwork.field.allowLanAccessDescription")}
          description={lanBlockedByEnterprise() ? (
            <Text testID={id("enterprise-blocked")} class="block">{t("settings.openchamber.desktopNetwork.field.enterpriseBlocked")}</Text>
          ) : (
            <View>
              <Text testID={id("warning")} class="block text-status-warning/85">
                {t("settings.openchamber.desktopNetwork.field.warning")}
              </Text>
              {lanRequiresPassword() || lanBlockedByMissingPassword() ? (
                <Text testID={id("password-required")} class="block text-status-warning/85">
                  {t("settings.openchamber.desktopNetwork.field.passwordRequiredWarning")}
                </Text>
              ) : null}
            </View>
          )}
          ariaLabel={t("settings.openchamber.desktopNetwork.field.allowLanAccessAria")}
        />

        {lanUrl() && !lanBlockedByEnterprise() ? (
          <Text testID={id("lan-url")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {isDirty() && !savedValue()
              ? t("settings.openchamber.desktopNetwork.hint.openAfterRestart")
              : t("settings.openchamber.desktopNetwork.hint.openNow")}
            <Text class="font-mono text-foreground">{lanUrl()}</Text>
          </Text>
        ) : null}

        {error() ? (
          <Text testID={id("error")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{error()}</Text>
        ) : null}

        <Button
          testID={id("save")}
          size="xs"
          onPress={() => void handleSaveAndRestart()}
          disabled={saveDisabled()}
          class="mt-[0.09375rem] self-start !font-normal"
          label={isSaving() ? t("settings.common.actions.saving") : t("settings.openchamber.desktopNetwork.actions.saveAndRestart")}
        />
      </SettingsSection>
    </If>
  );
}
