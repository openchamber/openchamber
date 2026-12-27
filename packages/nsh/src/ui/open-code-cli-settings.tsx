import { cleanup, signal, Text, View } from "nsh";

import { updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";

import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { readSettings } from "../host/held-settings";
import type { LoadedSettings } from "../host/held-settings";
import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { ExternalOpenCodePluginBanner } from "./external-open-code-plugin-banner";
import { Icon } from "./icon";
import { Input } from "./input/input";
import {
  SettingsAnchorView,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsInset,
  SettingsSection,
} from "./settings-section";
import { toast } from "./toast";

export type ReloadOpenCodeConfiguration = (options: { message: string; scopes: string[] }) => Promise<void>;

export type OpenCodeCliSettingsProps = {
  pinnedBinary?: string | null;
  connectedToSharedService?: (refreshKey: number) => boolean;
  isDesktopShell?: boolean;
  requestFileAccess?: () => Promise<{ success: boolean; path?: string }>;
  heldSettings?: HeldAnswer<LoadedSettings>;
  reloadOpenCodeConfiguration?: ReloadOpenCodeConfiguration;
  restartOpenCode?: () => Promise<void>;
  sharedServiceRestartCommand?: string;
  testID?: string;
};

const unquote = (value: string) => {
  const trimmed = value.trim();
  const quoted = trimmed.length >= 2
    && ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'")));
  return quoted ? trimmed.slice(1, -1).trim() : trimmed;
};

export function OpenCodeCliSettings(props: OpenCodeCliSettingsProps) {
  const value = signal("");
  const useSharedService = signal(false);
  const connectionRefreshKey = signal(0);
  const isLoading = signal(true);
  const isSaving = signal(false);
  const showUpdateNotifications = select(useUIStore, (state) => state.showOpenCodeUpdateNotifications);
  const pinnedBinary = () => props.pinnedBinary ?? null;
  const connectedToSharedService = () => props.connectedToSharedService?.(connectionRefreshKey()) === true;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const bumpConnection = () => connectionRefreshKey.set(connectionRefreshKey() + 1);

  let savedBinary = "";
  cleanup((props.heldSettings ?? heldAnswer<LoadedSettings>()).follow(readSettings, (settings) => {
    const binary = settings.opencodeBinary ?? "";
    if (value() === savedBinary) value.set(binary);
    savedBinary = binary;
    if (!isSaving()) useSharedService.set(settings.useGlobalOpenCodeService === true);
    isLoading.set(false);
  }, () => isLoading.set(false)));

  const handleBrowse = async () => {
    if (props.isDesktopShell !== true || !props.requestFileAccess) return;
    try {
      const selected = await props.requestFileAccess();
      if (selected.success && selected.path && selected.path.trim().length > 0) value.set(selected.path.trim());
    } catch {
      return;
    }
  };

  const handleSaveAndReload = async () => {
    isSaving.set(true);
    try {
      await updateDesktopSettings({ opencodeBinary: unquote(value()) });
      await props.reloadOpenCodeConfiguration?.({
        message: t("settings.openchamber.opencodeCli.actions.restartingOpenCode"),
        scopes: ["all"],
      });
    } catch (error) {
      if (error instanceof Error && "requiresManualRestart" in error && error.requiresManualRestart === true) {
        toast.warning(t("settings.openchamber.opencodeCli.restart.manualRequired"));
        return;
      }
      toast.error(t("settings.openchamber.opencodeCli.restart.failed"));
    } finally {
      isSaving.set(false);
      bumpConnection();
    }
  };

  const handleRestart = async () => {
    isSaving.set(true);
    try {
      await props.restartOpenCode?.();
    } finally {
      isSaving.set(false);
      bumpConnection();
    }
  };

  const handleShowUpdateNotificationsChange = (enabled: boolean) => {
    snapshot(useUIStore).setShowOpenCodeUpdateNotifications(enabled);
    void updateDesktopSettings({ showOpenCodeUpdateNotifications: enabled });
  };

  const handleUseSharedServiceChange = async (enabled: boolean) => {
    const previous = useSharedService();
    useSharedService.set(enabled);
    isSaving.set(true);
    try {
      const saved = await updateDesktopSettings({ useGlobalOpenCodeService: enabled });
      if (!saved.ok) throw new Error(t("settings.openchamber.opencodeCli.restart.failed"));
      await props.reloadOpenCodeConfiguration?.({
        message: t("settings.openchamber.opencodeCli.actions.restartingOpenCode"),
        scopes: ["all"],
      });
    } catch (error) {
      useSharedService.set(previous);
      await updateDesktopSettings({ useGlobalOpenCodeService: previous }).catch(() => undefined);
      const reason = error instanceof Error && error.message ? error.message : t("settings.openchamber.opencodeCli.restart.failed");
      toast.error(t("settings.openchamber.opencodeCli.sharedServiceSwitchFailed", { reason }));
    } finally {
      isSaving.set(false);
      bumpConnection();
    }
  };

  const busy = () => isLoading() || isSaving();

  return (
    <SettingsSection testID={props.testID} title={t("settings.openchamber.opencodeCli.title")}>
      <View class="flex-col gap-0.5">
        <SettingsFieldRow
          settingsItem="sessions.opencode-binary"
          label={t("settings.openchamber.opencodeCli.field.binaryPath")}
          info={
            <Text>
              {t("settings.openchamber.opencodeCli.tipPrefix")}{" "}
              <Text class="font-mono">OPENCODE_BINARY</Text>{" "}
              {t("settings.openchamber.opencodeCli.tipMiddle")}{" "}
              <Text class="font-mono">~/.config/openchamber/settings.json</Text>.
            </Text>
          }
          description={pinnedBinary() ? t("settings.openchamber.opencodeCli.field.pinnedByAdministrator") : undefined}
          alignEnd={false}
          controlClass="@xl:w-[20rem]"
        >
          <Input
            testID={part("binary")}
            value={pinnedBinary() ?? value()}
            onChange={(next) => value.set(next)}
            placeholder={t("settings.openchamber.opencodeCli.field.binaryPathPlaceholder")}
            label={t("settings.openchamber.opencodeCli.field.binaryPath")}
            disabled={busy() || pinnedBinary() !== null}
            class="h-8 min-w-0 flex-1"
            inputClass="font-mono text-[12px] leading-[16px] max-[1025px]:pointer-coarse:leading-[21px]"
          />
          <Button
            testID={part("browse")}
            variant="outline"
            size="xs"
            onPress={() => void handleBrowse()}
            disabled={busy() || props.isDesktopShell !== true || pinnedBinary() !== null}
            class={SETTINGS_ICON_BUTTON_CLASS}
            accessibilityLabel={t("settings.openchamber.opencodeCli.actions.browseAria")}
          >
            <Icon name="folder" class="h-4 w-4" />
          </Button>
        </SettingsFieldRow>

        <SettingsInset class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            settingsItem="sessions.opencode-shared-service"
            checked={useSharedService()}
            onChange={(enabled: boolean) => void handleUseSharedServiceChange(enabled)}
            disabled={isLoading()} busy={isSaving()}
            label={t("settings.openchamber.opencodeCli.field.useSharedService")}
            info={t("settings.openchamber.opencodeCli.field.useSharedServiceInfo")}
            ariaLabel={t("settings.openchamber.opencodeCli.field.useSharedServiceAria")}
          />

          <ExternalOpenCodePluginBanner refreshKey={connectionRefreshKey()} />

          <SettingsCheckboxRow
            settingsItem="sessions.opencode-update-notifications"
            checked={showUpdateNotifications()}
            onChange={handleShowUpdateNotificationsChange}
            label={t("settings.openchamber.opencodeCli.field.showUpdateNotifications")}
            ariaLabel={t("settings.openchamber.opencodeCli.field.showUpdateNotificationsAria")}
          />

          <SettingsAnchorView settingsItem="sessions.opencode-restart" class="flex-row flex-wrap justify-start gap-2 py-1.5">
            <Button
              testID={part("save")}
              size="xs"
              onPress={() => void handleSaveAndReload()}
              disabled={busy() || pinnedBinary() !== null}
              class="shrink-0 font-normal"
              label={isSaving() ? t("settings.openchamber.opencodeCli.actions.restartingOpenCode") : t("settings.openchamber.opencodeCli.actions.saveAndReload")}
            />
            <Button
              testID={part("restart")}
              variant="outline"
              size="xs"
              onPress={() => void handleRestart()}
              disabled={busy() || connectedToSharedService()}
              class="shrink-0 font-normal"
              label={t("settings.openchamber.opencodeCli.actions.restart")}
            />
          </SettingsAnchorView>
          {connectedToSharedService() ? (
            <Text testID={part("shared-command")} class="pb-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t("settings.openchamber.opencodeCli.restart.sharedServiceCommand")}{" "}
              <Text class="font-mono">{props.sharedServiceRestartCommand ?? ""}</Text>
            </Text>
          ) : null}
        </SettingsInset>
      </View>
    </SettingsSection>
  );
}
