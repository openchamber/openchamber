import { computed, signal, Text, untracked, View } from "nsh";
import type { ImageAsset, Signal } from "nsh";

import type { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { clockStep, waitingBlink } from "./clock";
import { Icon } from "./icon";
import { SETTINGS_LINK_CLASS } from "./jev-access-note";
import { Select } from "./select";
import {
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SETTINGS_CALLOUT_TITLE_CLASS,
  SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from "./settings-section";
import type { TunnelMode, ManagedRemoteTunnelPreset, TunnelSessionRecord, TunnelProviderCapability, TunnelCheckResponse, TunnelSettingsWrite, TtlOption, StartTunnelRequest } from "./tunnel-settings-model";
import { TUNNEL_MODE_OPTIONS, isTunnelMode, formatInteger, BOOTSTRAP_TTL_OPTIONS, SESSION_TTL_OPTIONS } from "./tunnel-settings-model";
import { useTunnelState } from "./tunnel-settings-state";
import { useTunnelSettingsActions } from "./tunnel-settings-actions";
import { useTunnelRunActions } from "./tunnel-settings-run";
import { ManagedRemoteTunnels, ManagedLocalConfig } from "./tunnel-settings-managed";
import { TunnelConnection } from "./tunnel-settings-connection";
import { TunnelSessions } from "./tunnel-settings-sessions";

export type { TunnelMode, TunnelSettingsWrite } from "./tunnel-settings-model";
type ApiTunnelMode = TunnelMode;

const MANAGED_REMOTE_TUNNEL_DOC_URL = 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/';
const MANAGED_LOCAL_TUNNEL_DOC_URL = 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/';

export interface TunnelStatusResponse {
  active: boolean;
  enterpriseMode?: boolean;
  url: string | null;
  mode?: ApiTunnelMode;
  hasManagedRemoteTunnelToken?: boolean;
  managedRemoteTunnelHostname?: string | null;
  hasBootstrapToken?: boolean;
  bootstrapExpiresAt?: number | null;
  managedRemoteTunnelTokenPresetIds?: string[];
  managedRemoteTunnelPresets?: ManagedRemoteTunnelPreset[];
  activeTunnelMode?: ApiTunnelMode | null;
  activeSessions?: TunnelSessionRecord[];
  localPort?: number;
  policy?: string;
  ttlConfig?: {
    bootstrapTtlMs?: number | null;
    sessionTtlMs?: number;
  };
}

export interface TunnelStartResponse {
  ok?: boolean;
  error?: string;
  url?: string;
  connectUrl?: string | null;
  bootstrapExpiresAt?: number | null;
  activeTunnelMode?: ApiTunnelMode | null;
  mode?: ApiTunnelMode;
  activeSessions?: TunnelSessionRecord[];
  managedRemoteTunnelTokenPresetIds?: string[];
  localPort?: number;
  replacedTunnel?: boolean;
  revokedBootstrapCount?: number;
  invalidatedSessionCount?: number;
  approvalUrl?: string;
}

const getProviderLabel = (provider: string): string => {
  if (provider === 'cloudflare') {
    return 'Cloudflare';
  }
  if (provider === 'ngrok') {
    return 'Ngrok';
  }
  if (provider === 'tailscale') {
    return 'Tailscale';
  }
  return provider;
};

function ProviderOptionLabel(props: ProviderOptionLabelProps) {
  const provider = props.provider;
  const label = getProviderLabel(provider);
  const isCloudflare = provider === 'cloudflare';
  const isNgrok = provider === 'ngrok';

  return (
    <Text class="flex-row items-center gap-2">
      <Icon name="cloud" class={cx('size-4 shrink-0', isCloudflare || isNgrok ? 'text-status-warning' : 'text-muted-foreground')} />
      <Text>{label}</Text>
    </Text>
  );
};

const ttlOptionValue = (options: TtlOption[], ttlMs: number | null, fallback: string) => {
  const matched = options.find((entry) => entry.ms === ttlMs);
  return matched?.value || fallback;
};

type ProviderOptionLabelProps = { provider: string };

export type TunnelSettingsHost = {
  check: (provider?: string, signal?: AbortSignal) => Promise<TunnelCheckResponse>;
  status: (signal?: AbortSignal) => Promise<TunnelStatusResponse>;
  providers: (signal: AbortSignal) => Promise<TunnelProviderCapability[]>;
  start: (request: StartTunnelRequest) => Promise<TunnelStartResponse>;
  stop: () => Promise<void>;
  readSettings: () => ReturnType<typeof loadDesktopSettings>;
  writeSettings: (payload: TunnelSettingsWrite) => ReturnType<typeof updateDesktopSettings>;
};

export type TunnelSettingsProps = {
  host?: TunnelSettingsHost;
  runtimePort?: number | null;
  pickConfigPath?: () => Promise<string | null>;
  generateQr?: (url: string) => Promise<string | ImageAsset>;
  testID?: string;
};

function useTunnelView(props: TunnelSettingsProps, timerActive: Signal<boolean>, checkActive: Signal<boolean>, second: () => number, blink: () => boolean, timeFormatPreference: () => TimeFormatPreference) {
  const tunnel = useTunnelState(props, blink, second, timerActive, checkActive);
  const {
    host, providerCapabilities, tunnelMode, enterpriseLocked, tunnelProvider, selectedHttpsPort, sessionTtlMs, bootstrapTtlMs, state,
    part, checkingBlink, isSavingMode, displayedDependencyInstallInfo, tunnelModeOptions, httpsPortOptions,
    providerSupportsManagedModes, openExternal, hasLoaded, isSavingTtl, renderedSessionRecords,
  } = tunnel;

  const settings = useTunnelSettingsActions(tunnel);
  const { saveTunnelSettings, handleProviderChange } = settings;

  const run = useTunnelRunActions(tunnel, settings);
  const { handleModeChange, handleBootstrapTtlChange, handleSessionTtlChange } = run;

  if (state === 'checking') {
    return { page: () => (
      <View class="flex-row items-center justify-center py-12" testID={part("checking")} accessibilityLiveRegion="polite">
        <View class={cx('h-1.5 w-1.5 rounded-full bg-foreground', checkingBlink)} accessibilityLabel={t('settings.openchamber.tunnel.state.loading')} />
      </View>
    ) };
  }

  if (enterpriseLocked) {
    return { page: () => (
      <SettingsSection title={t('settings.openchamber.tunnel.title')}>
        <Text class={SETTINGS_DESCRIPTION_CLASS}>{t('settings.openchamber.tunnel.enterpriseMode')}</Text>
      </SettingsSection>
    ) };
  }

  const controlsBusy = !host || isSavingMode || state === 'starting' || state === 'stopping';
  const modeLabel = translate(TUNNEL_MODE_OPTIONS.find((option) => option.value === tunnelMode)?.labelKey ?? 'settings.openchamber.tunnel.option.mode.quick.label');

  const setup = () => (
    <>
        {state === 'not-available' && (
          <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
            <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
            <View class="min-w-0 flex-1 gap-1">
              <Text class={SETTINGS_CALLOUT_TITLE_CLASS}>
                {t('settings.openchamber.tunnel.notAvailable.dependencyNotFound', { dependency: displayedDependencyInstallInfo.dependency })}
              </Text>
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.notAvailable.installHint')}</Text>
              <Text class="block rounded bg-muted/50 px-2 py-1 font-mono text-xs leading-4 max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] text-foreground">
                {displayedDependencyInstallInfo.installCommand}
              </Text>
            </View>
          </View>
        )}

        <View>
          <SettingsFieldRow label={t('settings.openchamber.tunnel.field.provider')} settingsItem="tunnel.provider">
            <Select
              testID={part("provider")}
              label={t('settings.openchamber.tunnel.field.provider')}
              value={tunnelProvider}
              onValueChange={(value) => void handleProviderChange(value)}
              disabled={controlsBusy}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              options={[
                ...(providerCapabilities.length ? providerCapabilities.map((capability) => capability.provider) : ['cloudflare']).map((provider) => ({ value: provider, title: getProviderLabel(provider) })),
                { value: '__more-soon', title: t('settings.openchamber.tunnel.option.moreProvidersSoon'), disabled: true },
              ]}
              renderOption={(option) => option.disabled ? <Text>{option.title}</Text> : <ProviderOptionLabel provider={option.value} />}
              placeholder={t('settings.openchamber.tunnel.field.providerPlaceholder')}
            />
          </SettingsFieldRow>

          <SettingsFieldRow label={t('settings.openchamber.tunnel.field.tunnelType')} settingsItem="tunnel.type">
            <SettingsChipGroup
              testID={part("modes")}
              value={tunnelMode}
              accessibilityLabel={t('settings.openchamber.tunnel.field.tunnelType')}
              onChange={(mode: string) => {
                if (isTunnelMode(mode)) void handleModeChange(mode);
              }}
              options={tunnelModeOptions.map((option) => ({
                value: option.value,
                label: translate(option.labelKey),
                tooltip: translate(option.tooltipKey),
                disabled: controlsBusy,
              }))}
            />
          </SettingsFieldRow>

          {httpsPortOptions && selectedHttpsPort !== null && (
            <SettingsFieldRow
              label={t('settings.openchamber.tunnel.field.httpsPort')}
              info={t('settings.openchamber.tunnel.field.httpsPortInfo')}
            >
              <Select
                testID={part("https-port")}
                label={t('settings.openchamber.tunnel.field.httpsPort')}
                value={String(selectedHttpsPort)}
                onValueChange={(value) => void saveTunnelSettings({ tunnelHttpsPort: Number(value) })}
                disabled={controlsBusy}
                triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                options={httpsPortOptions.map((port) => ({ value: String(port), title: formatInteger(port) }))}
              />
            </SettingsFieldRow>
          )}
        </View>

        {tunnelMode === 'funnel' && (
          <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
            <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
              {t('settings.openchamber.tunnel.warning.funnelPublic')}
            </Text>
          </View>
        )}

        {tunnelMode === 'quick' && (
          <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
            <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
            <View class="min-w-0 shrink gap-1">
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                {t('settings.openchamber.tunnel.option.mode.quick.tooltip')}
              </Text>
              {providerSupportsManagedModes && (
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                  {t('settings.openchamber.tunnel.warning.quickModeReliability')}
                </Text>
              )}
            </View>
          </View>
        )}

        {tunnelMode === 'managed-remote' && (
          <View class="flex-row flex-wrap items-baseline gap-1">
            <Text class={SETTINGS_HELPER_CLASS}>
            {t('settings.openchamber.tunnel.note.managedRemoteRequiresDomain')}</Text>
            <View role="button" focusable

              class={cx('flex-row items-center gap-1', SETTINGS_LINK_CLASS)}
              onPress={() => {
                void openExternal(MANAGED_REMOTE_TUNNEL_DOC_URL);
              }}
            >
              <Text class={cx(SETTINGS_HELPER_CLASS, SETTINGS_LINK_CLASS)}>{t('settings.openchamber.tunnel.actions.openManagedRemoteDocs')}</Text>
              <Icon name="external-link" class="size-3.5" />
            </View>
          </View>
        )}

        {tunnelMode === 'managed-local' && (
          <View class="flex-row flex-wrap items-baseline gap-1">
            <Text class={SETTINGS_HELPER_CLASS}>
            {t('settings.openchamber.tunnel.note.managedLocalUsesConfig')}</Text>
            <View role="button" focusable

              class={cx('flex-row items-center gap-1', SETTINGS_LINK_CLASS)}
              onPress={() => {
                void openExternal(MANAGED_LOCAL_TUNNEL_DOC_URL);
              }}
            >
              <Text class={cx(SETTINGS_HELPER_CLASS, SETTINGS_LINK_CLASS)}>{t('settings.openchamber.tunnel.actions.openManagedLocalDocs')}</Text>
              <Icon name="external-link" class="size-3.5" />
            </View>
          </View>
        )}

    </>
  );

  const rest = () => (
    <>
      <TunnelConnection tunnel={tunnel} run={run} modeLabel={modeLabel} controlsBusy={controlsBusy} />

      <SettingsSection title={t('settings.layout.tunnel.section.lifetime')} settingsItem="tunnel.ttl">
        <SettingsFieldRow label={t('settings.openchamber.tunnel.field.connectLinkTtl')}>
          <Select
            testID={part("bootstrap-ttl")}
            label={t('settings.openchamber.tunnel.field.connectLinkTtl')}
            value={ttlOptionValue(BOOTSTRAP_TTL_OPTIONS, bootstrapTtlMs, '1800000')}
            onValueChange={(value) => void handleBootstrapTtlChange(value)}
            disabled={isSavingTtl || controlsBusy}
            triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            options={BOOTSTRAP_TTL_OPTIONS.map((option) => ({ value: option.value, title: `${formatInteger(option.amount)}${option.unit}` }))}
          />
        </SettingsFieldRow>
        <SettingsFieldRow label={t('settings.openchamber.tunnel.field.tunnelSessionTtl')}>
          <Select
            testID={part("session-ttl")}
            label={t('settings.openchamber.tunnel.field.tunnelSessionTtl')}
            value={ttlOptionValue(SESSION_TTL_OPTIONS, sessionTtlMs, '28800000')}
            onValueChange={(value) => void handleSessionTtlChange(value)}
            disabled={isSavingTtl || controlsBusy}
            triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            options={SESSION_TTL_OPTIONS.map((option) => ({ value: option.value, title: `${formatInteger(option.amount)}${option.unit}` }))}
          />
        </SettingsFieldRow>
      </SettingsSection>

      {renderedSessionRecords.length > 0 && (
        <TunnelSessions tunnel={tunnel} timeFormatPreference={timeFormatPreference} />
      )}
    </>
  );

  const managed = tunnelMode === 'managed-remote' && hasLoaded ? 'remote' : tunnelMode === 'managed-local' ? 'local' : null;
  return { page: null, tunnel, run, settings, setup, rest, managed };
}

type TunnelView = ReturnType<typeof useTunnelView>;
type ReadyTunnelView = Extract<TunnelView, { page: null }>;

function ReadyTunnelSettings(props: { view: () => ReadyTunnelView }) {
  const managed = computed(() => props.view().managed);
  return (
    <>
      <SettingsSection
        title={t('settings.layout.tunnel.section.setup')}
        info={(
          <View class="gap-1">
            <Text>{t('settings.openchamber.tunnel.description')}</Text>
            <Text>{t('settings.openchamber.tunnel.note.serverSideEnforced')}</Text>
            <Text>{t('settings.openchamber.tunnel.note.connectLinksOneTime')}</Text>
          </View>
        )}
        contentClass="gap-4"
      >
        {() => props.view().setup()}
        {() => managed() === 'remote' ? (
          <ManagedRemoteTunnels tunnel={() => props.view().tunnel} run={() => props.view().run} settings={() => props.view().settings} />
        ) : managed() === 'local' ? (
          <ManagedLocalConfig tunnel={() => props.view().tunnel} settings={() => props.view().settings} />
        ) : null}
      </SettingsSection>
      {() => props.view().rest()}
    </>
  );
}

export function TunnelSettings(props: TunnelSettingsProps) {
  const timeFormatPreference = select(useUIStore, (state) => state.timeFormatPreference);
  const timerActive = signal(false);
  const checkActive = signal(true);
  const second = clockStep(timerActive, "second");
  const blink = waitingBlink(checkActive);
  const view = useHook(() => useTunnelView(props, timerActive, checkActive, second, blink, timeFormatPreference));
  const page = computed(() => view().page);
  const ready = computed((last?: ReadyTunnelView | null): ReadyTunnelView | null => {
    const next = view();
    return next.page === null ? next : last ?? null;
  });
  return (
    <View testID={props.testID}>
      {() => {
        const show = page();
        if (show) return show();
        const first = untracked(ready);
        return first && <ReadyTunnelSettings view={() => ready() ?? first} />;
      }}
    </View>
  );
}
