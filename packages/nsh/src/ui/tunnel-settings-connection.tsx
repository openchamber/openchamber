import { computed, Image, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Select } from "./select";
import { SETTINGS_HELPER_CLASS, SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsFieldRow, SettingsSection, SettingsStackedField } from "./settings-section";
import { Spinner } from "./spinner";
import type { TunnelRunActions } from "./tunnel-settings-run";
import type { LoadedTunnel } from "./tunnel-settings-state";

type ConnectionView = { tunnel: LoadedTunnel; run: TunnelRunActions; modeLabel: string; controlsBusy: boolean };

function StartTunnel(own: ConnectionView) {
  const { tunnel, run, modeLabel, controlsBusy } = own;
  const {
    tunnelMode, part, selectedPreset, managedRemoteTunnelPresets, willReplaceActiveTunnel, state, host, isSavingMode, isReloading,
    isManagedLocalConfigPathInvalid,
  } = tunnel;
  const { handleSelectPreset, handleStart } = run;

  return (
    <>
      <Text class={SETTINGS_HELPER_CLASS}>
        {t('settings.openchamber.tunnel.note.startModeAndGenerateLink', { mode: modeLabel })}
      </Text>

      {tunnelMode === 'managed-remote' && (
        <SettingsFieldRow label={t('settings.openchamber.tunnel.field.managedRemoteTunnelToConnect')}>
          <Select
            testID={part("saved-tunnel")}
            label={t('settings.openchamber.tunnel.field.managedRemoteTunnelToConnect')}
            value={selectedPreset?.id ?? null}
            onValueChange={(value) => void handleSelectPreset(value)}
            disabled={controlsBusy || managedRemoteTunnelPresets.length <= 1}
            triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            placeholder={t('settings.openchamber.tunnel.field.selectSavedTunnelPlaceholder')}
            fitContent
            options={managedRemoteTunnelPresets.map((preset) => ({ value: preset.id, title: preset.name }))}
          />
        </SettingsFieldRow>
      )}

      {willReplaceActiveTunnel && (
        <View class="flex-row items-start gap-2 rounded-lg bg-status-warning-background p-3">
          <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
            {t('settings.openchamber.tunnel.warning.replacesActiveTunnel')}
          </Text>
        </View>
      )}

      <Button
        size="sm"
        class="self-start"
        testID={part("start")}
        onPress={handleStart}
        disabled={
          state === 'starting'
          || !host || isSavingMode || isReloading
          || (tunnelMode === 'managed-remote' && !selectedPreset)
          || (tunnelMode === 'managed-local' && isManagedLocalConfigPathInvalid)
        }
      >
        {state === 'starting' ? <Spinner class="size-3.5" /> : null}
        <Text>{state === 'starting'
          ? t('settings.openchamber.tunnel.actions.startingTunnel')
          : t('settings.openchamber.tunnel.actions.startTunnel')}</Text>
      </Button>
    </>
  );
}

function ReadyTunnel(own: { view: () => ConnectionView; url: string }) {
  const tunnel = () => own.view().tunnel;
  const run = () => own.view().run;
  const part = tunnel().part;
  const connectUrl = computed(() => tunnel().isConnectLinkLive ? tunnel().tunnelInfo?.connectUrl || null : null);
  const copied = computed(() => tunnel().copied);
  const stopping = computed(() => tunnel().state === 'stopping');
  const qr = computed(() => tunnel().qrDataUrl);
  const expires = () => tunnel().tunnelInfo?.bootstrapExpiresAt ? tunnel().bootstrapRemainingText : t('settings.openchamber.tunnel.state.never');

  return (
    <>
      <View class="flex-row items-center gap-2">
        <View class="size-2 shrink-0 rounded-full bg-status-success" />
        <Text class="text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{t('settings.openchamber.tunnel.state.tunnelReady')}</Text>
      </View>

      <SettingsStackedField
        label={t(tunnel().activeTunnelMode === 'serve'
          ? 'settings.openchamber.tunnel.field.tailnetUrlHint'
          : 'settings.openchamber.tunnel.field.publicUrlHint')}
        controlClass="max-w-none"
      >
        <Text class="font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] block min-w-0 truncate rounded-md bg-tile-inset px-2 py-1.5 text-xs text-foreground" tooltip={rowTooltip(own.url)}>
          {own.url}
        </Text>
      </SettingsStackedField>

      {() => connectUrl() && (
        <View class="flex-col gap-4 @xl:flex-row @xl:items-start">
          <SettingsStackedField
            label={t('settings.openchamber.tunnel.field.connectLink')}
            description={`${t('settings.openchamber.tunnel.field.expires')}: ${expires()}`}
            descriptionPlacement="after"
            class="min-w-0 flex-1"
            controlClass="max-w-none"
          >
            <Text class="font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] block min-w-0 flex-1 truncate rounded-md bg-tile-inset px-2 py-1.5 text-xs text-foreground" tooltip={rowTooltip(connectUrl())}>
              {connectUrl()}
            </Text>
            <Button size="sm" variant="ghost" testID={part("copy")}
              onPress={() => void run().handleCopyUrl()} class="shrink-0 gap-1.5">
              {() => copied()
                ? <Icon name="check" class="size-3.5 text-status-success" />
                : <Icon name="file-copy" class="size-3.5" />}
              <Text>{copied() ? t('settings.openchamber.tunnel.actions.copied') : t('settings.common.actions.copyAll')}</Text>
            </Button>
          </SettingsStackedField>

          <View class="flex-row shrink-0 flex-col items-center gap-2 bg-surface-elevated rounded-lg p-3">
            {() => {
              const src = qr();
              return src ? <Image testID={part("qr")} src={src} accessibilityLabel={t('settings.openchamber.tunnel.field.connectQrAlt')} class="size-40" /> : <View class="size-40 rounded bg-muted/30" />;
            }}
            <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.note.scanQrToConnect')}</Text>
          </View>
        </View>
      )}

      <View class="flex-row flex-wrap items-center gap-2">
        <Button
          size="sm"
          testID={part("new-link")}
          onPress={() => void run().handleStart()}
          disabled={stopping() || tunnel().isSavingMode || (tunnel().tunnelMode === 'managed-local' && tunnel().isManagedLocalConfigPathInvalid)}
        >
          <Icon name="restart" class="size-3.5" />
          <Text>{t('settings.openchamber.tunnel.actions.newConnectLink')}</Text>
        </Button>

        <Button
          size="sm"
          variant="ghost"
          testID={part("stop")}
          onPress={() => void run().handleStop()}
          disabled={stopping() || tunnel().isSavingMode}
          class="text-status-error"
        >
          {() => stopping()
            ? <><Spinner class="size-3.5" /><Text>{t('settings.openchamber.tunnel.actions.stopping')}</Text></>
            : <Text>{t('settings.openchamber.tunnel.actions.stopTunnel')}</Text>}
        </Button>
      </View>
    </>
  );
}

function TunnelError(own: { tunnel: LoadedTunnel; run: TunnelRunActions }) {
  const { errorMessage, approvalUrl, openExternal, part, host } = own.tunnel;
  const { handleStart } = own.run;

  return (
    <View class="flex-row flex-wrap items-center gap-2">
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{errorMessage}</Text>
      {approvalUrl && (
        <Button
          size="sm"
          variant="outline"
          onPress={() => {
            void openExternal(approvalUrl);
          }}
        >
          <Text>{t('settings.openchamber.tunnel.actions.openTailscaleApproval')}</Text>
          <Icon name="external-link" class="size-3.5" />
        </Button>
      )}
      <Button size="sm" variant="ghost" testID={part("retry")} disabled={!host} onPress={handleStart}><Text>{t('settings.openchamber.tunnel.actions.retry')}</Text></Button>
    </View>
  );
}

export function TunnelConnection(own: { view: () => ConnectionView }) {
  const tunnel = () => own.view().tunnel;
  const readyUrl = computed(() => tunnel().isSelectedModeTunnelReady ? tunnel().tunnelInfo?.url ?? null : null);

  return (
    <SettingsSection
      title={t('settings.layout.tunnel.section.connection')}
      settingsItem="tunnel.start"
      contentClass="gap-4"
    >
      {() => {
        const url = readyUrl();
        return url === null ? null : <ReadyTunnel view={own.view} url={url} />;
      }}
      {() => readyUrl() === null ? <StartTunnel {...own.view()} /> : null}
      {() => tunnel().state === 'error' && tunnel().errorMessage ? <TunnelError tunnel={tunnel()} run={own.view().run} /> : null}
    </SettingsSection>
  );
}
