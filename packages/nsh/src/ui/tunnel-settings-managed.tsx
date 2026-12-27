import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

import { onFieldLeave } from "../host/focus";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_FIELD_LABEL_CLASS, SettingsAnchorView, SettingsGroupTitle } from "./settings-section";
import type { TunnelSettingsActions } from "./tunnel-settings-actions";
import { formatInteger } from "./tunnel-settings-model";
import type { ManagedRemoteTunnelPreset } from "./tunnel-settings-model";
import type { TunnelRunActions } from "./tunnel-settings-run";
import type { LoadedTunnel } from "./tunnel-settings-state";

const INPUT_CLASS = "h-[21px] flex-1 bg-transparent text-[14px] max-[1025px]:pointer-coarse:h-[23px] max-[1025px]:pointer-coarse:text-[16px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection";

const framed = (disabled: () => boolean, input: JSX.Element) => (
  <View class={cx(FIELD_SURFACE, "h-7 max-[1025px]:pointer-coarse:min-h-9 min-w-0 flex-row items-center px-2.5", disabled() && "opacity-50")}>
    <FieldEdges radius={7} />
    {input}
  </View>
);

function PresetRow(own: Remote & { preset: ManagedRemoteTunnelPreset; last: boolean }) {
  const { preset } = own;
  const part = own.tunnel().part;
  const rowToken = () => own.tunnel().sessionTokensByPresetId.get(preset.id) || '';
  const hasSavedToken = () => own.tunnel().savedTokenPresetIds.has(preset.id);
  const visit = onFieldLeave(() => {
    const token = rowToken().trim();
    if (token) void own.settings().persistManagedRemoteTunnelToken(preset.id, token);
  });
  const isOpen = computed(() => own.tunnel().expandedManagedRemoteTunnels.has(preset.id));
  const running = () => own.tunnel().state === 'starting' || own.tunnel().state === 'stopping';
  const busy = () => running() || own.tunnel().isSavingMode;

  return (
      <View
        testID={part(`preset-row-${preset.id}`)}
        class={cx(!own.last && 'border-b border-interactive-border')}
      >
        <Collapsible
          open={isOpen()}
          onOpenChange={(open) => {
            own.tunnel().setExpandedManagedRemoteTunnels((prev) => {
               const next = new Set(prev);
               if (open) next.add(preset.id);
               else next.delete(preset.id);
               return next;
             });
            if (open) {
              void own.run().handleSelectPreset(preset.id);
            }
          }}
          class="py-1.5"
        >
          <View class="flex-row items-start gap-2 px-3">
            <CollapsibleTrigger
              testID={part(`preset-${preset.id}`)}
              accessibilityLabel={preset.name}
              class="group flex-1 justify-start gap-2 rounded-md px-0 py-1 pe-1 text-start hover:bg-interactive-hover"
            >
              {() => isOpen()
                ? <Icon name="arrow-down-s" class="h-4 w-4 text-muted-foreground" />
                : <Icon name="arrow-right-s" class="h-4 w-4 text-muted-foreground" />}
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] min-w-0 flex-1 truncate text-foreground">{preset.name}</Text>
            </CollapsibleTrigger>

            <Button
              variant="ghost"
              size="xs"
              class="h-7 w-7 p-0 text-muted-foreground hover:text-status-error"
              accessibilityLabel={t('settings.openchamber.tunnel.actions.removePresetAria', { name: preset.name })}
              onPress={() => {
                void own.run().handleRemovePreset(preset.id);
              }}
              disabled={busy()}
            >
              <Icon name="delete-bin" class="size-4" />
            </Button>
          </View>

          <CollapsibleContent class="pt-1.5">
            <View class="gap-1 px-3 pb-2">
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.field.hostnameLabel')} <Text class="font-mono">{preset.hostname}</Text></Text>
              {framed(running, (
                <Input
                  masked
                  testID={part(`token-${preset.id}`)}
                  value={rowToken()}
                  onChange={({ value: nextValue }) => {
                    own.tunnel().setManagedRemoteValidationError(null);
                    own.tunnel().setSessionTokensByPresetId((prev) => new Map(prev).set(preset.id, nextValue));
                  }}
                  onFocus={visit.onFocus}
                  onBlur={visit.onBlur}
                  placeholder={hasSavedToken() ? t('settings.openchamber.tunnel.field.savedTokenAvailablePlaceholder') : t('settings.openchamber.tunnel.field.pasteTokenPlaceholder')}
                  submitBehavior="submit" class={INPUT_CLASS}
                  disabled={running()}
                />
              ))}
              <View class="flex-row items-center justify-end">
                <Button
                  variant="ghost"
                  size="xs"
                  class="!font-normal"
                  disabled={running() || rowToken().trim().length === 0}
                  onPress={() => {
                    void own.settings().persistManagedRemoteTunnelToken(preset.id, rowToken());
                  }}
                >
                  <Text>{t('settings.openchamber.tunnel.actions.saveToken')}</Text>
                </Button>
              </View>
            </View>
          </CollapsibleContent>
        </Collapsible>
      </View>
  );
}

type Remote = { tunnel: () => LoadedTunnel; run: () => TunnelRunActions; settings: () => TunnelSettingsActions };

export function ManagedRemoteTunnels(own: Remote) {
  const presets = computed(() => own.tunnel().managedRemoteTunnelPresets);
  const adding = computed(() => own.tunnel().isAddingPreset);
  const port = computed(() => own.tunnel().suggestedConnectorPort);
  const running = () => own.tunnel().state === 'starting' || own.tunnel().state === 'stopping';
  const busy = () => running() || own.tunnel().isSavingMode;
  const part = own.tunnel().part;

  return (
    <SettingsAnchorView settingsItem="tunnel.managed-remote" class="bg-oc-tile gap-2 rounded-lg p-3">
      {() => port() !== null && (
        <View class="rounded-md bg-status-info-background/60 px-2 py-1.5">
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-info">
            {t('settings.openchamber.tunnel.note.cloudflareConnectorTarget')} <Text class="font-mono">http://localhost:{formatInteger(port() ?? 0)}</Text>
          </Text>
        </View>
      )}

      <View class="-mb-1 flex items-center justify-between gap-3">
        <SettingsGroupTitle>{t('settings.openchamber.tunnel.section.savedManagedRemoteTunnels')}</SettingsGroupTitle>
        <Button
          variant="ghost"
          size="xs"
          class="!font-normal"
          testID={part("create")}
            pressed={adding()}
            onPress={() => own.tunnel().setIsAddingPreset((prev) => !prev)}
          disabled={busy()}
        >
          <Icon name="add" class="size-4" />
          <Text>{t('settings.common.actions.create')}</Text>
        </Button>
      </View>

      {() => presets().length > 0 ? (
        <View class="bg-tile-inset overflow-hidden rounded-md">
          {() => presets().map((preset, index) => <PresetRow {...own} preset={preset} last={index === presets().length - 1} />)}
        </View>
      ) : (
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.empty.noManagedRemoteTunnels')}</Text>
      )}

      {() => adding() && (
        <View class="bg-tile-inset gap-2 rounded-md p-2">
          {framed(busy, (
            <Input
              testID={part("preset-name")}
              value={own.tunnel().newPresetName}
              onChange={({ value }) => own.tunnel().setNewPresetName(value)}
              placeholder={t('settings.openchamber.tunnel.field.newPresetNamePlaceholder')}
              submitBehavior="submit" class={INPUT_CLASS}
              disabled={busy()}
            />
          ))}
          {framed(busy, (
            <Input
              testID={part("preset-hostname")}
              value={own.tunnel().newPresetHostname}
              onChange={({ value }) => own.tunnel().setNewPresetHostname(value)}
              placeholder={t('settings.openchamber.tunnel.field.newPresetHostnamePlaceholder')}
              submitBehavior="submit" class={INPUT_CLASS}
              disabled={busy()}
            />
          ))}
          {framed(busy, (
            <Input
              masked
              testID={part("preset-token")}
              value={own.tunnel().newPresetToken}
              onChange={({ value }) => own.tunnel().setNewPresetToken(value)}
              placeholder={t('settings.openchamber.tunnel.field.newPresetTokenPlaceholder')}
              submitBehavior="submit" class={INPUT_CLASS}
              disabled={busy()}
            />
          ))}
          {() => port() !== null && (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t('settings.openchamber.tunnel.note.cloudflareConnectorTargetUse')} <Text class="font-mono">http://localhost:{formatInteger(port() ?? 0)}</Text>.
            </Text>
          )}
          <View class="flex-row items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              class="!font-normal"
              onPress={() => {
                void own.run().handleSaveNewPreset();
              }}
              disabled={busy()}
            >
              <Text>{t('settings.common.actions.saveChanges')}</Text>
            </Button>
            <Button
              variant="ghost"
              size="xs"
              class="!font-normal"
              onPress={() => {
                own.tunnel().setIsAddingPreset(false);
                own.tunnel().setNewPresetName('');
                own.tunnel().setNewPresetHostname('');
                own.tunnel().setNewPresetToken('');
              }}
              disabled={busy()}
            >
              <Text>{t('settings.common.actions.cancel')}</Text>
            </Button>
          </View>
        </View>
      )}

      <View class="flex-row items-center gap-1.5">
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.note.tokensSavedPerTunnel')}</Text>
        <SettingsInfoHint>
          {t('settings.openchamber.tunnel.tooltip.tokensSavedPath')}
        </SettingsInfoHint>
      </View>

      {() => !own.tunnel().selectedPreset && own.tunnel().managedRemoteValidationError && (
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{own.tunnel().managedRemoteValidationError}</Text>
      )}
    </SettingsAnchorView>
  );
}

export function ManagedLocalConfig(own: { tunnel: () => LoadedTunnel; settings: () => TunnelSettingsActions }) {
  const part = own.tunnel().part;
  const visit = onFieldLeave(() => { void own.settings().handleManagedLocalConfigInputBlur(); });
  const custom = computed(() => Boolean(own.tunnel().managedLocalConfigPath));
  const busy = () => own.tunnel().state === 'starting' || own.tunnel().state === 'stopping' || own.tunnel().isSavingMode;

  return (
    <SettingsAnchorView settingsItem="tunnel.managed-local-config" class="bg-oc-tile gap-2 rounded-lg p-3">
      <View class="gap-1.5">
        <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.openchamber.tunnel.field.configurationFile')}</Text>
        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1">
            {framed(busy, (
              <Input
                testID={part("config-path")}
                accessibilityLabel={t('settings.openchamber.tunnel.field.configurationFile')}
                value={own.tunnel().managedLocalConfigPath || ''}
                onChange={({ value }) => {
                  own.settings().handleManagedLocalConfigInputChange(value);
                }}
                onFocus={visit.onFocus}
                onBlur={visit.onBlur}
                placeholder={t('settings.openchamber.tunnel.field.configurationFilePlaceholder')}
                submitBehavior="submit" class={INPUT_CLASS}
                disabled={busy()}
              />
            ))}
          </View>
          <Button
            variant="outline"
            size="xs"
            class="h-7 w-7 p-0"
            testID={part("browse")}
            accessibilityLabel={t('settings.openchamber.tunnel.actions.browseConfigFileAria')}
            onPress={() => {
              void own.settings().handleBrowseManagedLocalConfig();
            }}
            disabled={busy()}
          >
            <Icon name="folder" class="size-3.5" />
          </Button>
          {() => custom() && (
            <Button
              variant="ghost"
              size="xs"
              class="h-7 w-7 p-0"
              testID={part("clear")}
              accessibilityLabel={t('settings.openchamber.tunnel.actions.clearConfigFileAria')}
              onPress={() => {
                void own.settings().handleManagedLocalConfigClear();
              }}
              disabled={busy()}
            >
              <Icon name="close" class="size-3.5" />
            </Button>
          )}
        </View>
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {custom()
            ? t('settings.openchamber.tunnel.note.customConfigUsed')
            : t('settings.openchamber.tunnel.note.defaultConfigUsed')}
        </Text>
        {() => own.tunnel().isManagedLocalConfigPathInvalid && (
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{own.tunnel().managedLocalConfigExtensionError}</Text>
        )}
      </View>
    </SettingsAnchorView>
  );
}
