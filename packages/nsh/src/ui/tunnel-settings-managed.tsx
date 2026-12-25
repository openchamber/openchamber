import { Text, View } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Icon } from "./icon";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_FIELD_LABEL_CLASS, SettingsGroupTitle } from "./settings-section";
import type { TunnelSettingsActions } from "./tunnel-settings-actions";
import { formatInteger } from "./tunnel-settings-model";
import type { TunnelRunActions } from "./tunnel-settings-run";
import type { LoadedTunnel } from "./tunnel-settings-state";

export function ManagedRemoteTunnels(own: { tunnel: LoadedTunnel; run: TunnelRunActions; settings: TunnelSettingsActions }) {
  const { tunnel, run, settings } = own;
  const {
    suggestedConnectorPort, part, isAddingPreset, setIsAddingPreset, state, isSavingMode, managedRemoteTunnelPresets,
    sessionTokensByPresetId, savedTokenPresetIds, expandedManagedRemoteTunnels, setExpandedManagedRemoteTunnels,
    setManagedRemoteValidationError, setSessionTokensByPresetId, newPresetName, setNewPresetName, newPresetHostname,
    setNewPresetHostname, newPresetToken, setNewPresetToken, selectedPreset, managedRemoteValidationError,
  } = tunnel;
  const { handleSelectPreset, handleRemovePreset, handleSaveNewPreset } = run;
  const { persistManagedRemoteTunnelToken } = settings;

  return (
    <View class="bg-surface-elevated gap-2 rounded-lg p-3">
      {suggestedConnectorPort !== null && (
        <View class="rounded-md bg-status-info-background/60 px-2 py-1.5">
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-info">
            {t('settings.openchamber.tunnel.note.cloudflareConnectorTarget')} <Text class="font-mono">http://localhost:{formatInteger(suggestedConnectorPort)}</Text>
          </Text>
        </View>
      )}

      <View class="mb-1 flex items-center justify-between gap-3">
        <SettingsGroupTitle>{t('settings.openchamber.tunnel.section.savedManagedRemoteTunnels')}</SettingsGroupTitle>
        <Button
          variant="ghost"
          size="xs"
          class="!font-normal"
          testID={part("create")}
            pressed={isAddingPreset}
            onPress={() => setIsAddingPreset((prev) => !prev)}
          disabled={state === 'starting' || state === 'stopping' || isSavingMode}
        >
          <Icon name="add" class="size-4" />
          <Text>{t('settings.common.actions.create')}</Text>
        </Button>
      </View>

      {managedRemoteTunnelPresets.length > 0 ? (
        <View class="bg-tile-inset overflow-hidden rounded-md">
          {managedRemoteTunnelPresets.map((preset, index) => {
            const rowToken = sessionTokensByPresetId.get(preset.id) || '';
            const hasSavedToken = savedTokenPresetIds.has(preset.id);
            const isOpen = expandedManagedRemoteTunnels.has(preset.id);

            return (
              <View
                testID={part(`preset-row-${preset.id}`)}
                class={cx(index < managedRemoteTunnelPresets.length - 1 && 'border-b border-interactive-border')}
              >
                <Collapsible
                  open={isOpen}
                  onOpenChange={(open) => {
                    setExpandedManagedRemoteTunnels((prev) => {
                       const next = new Set(prev);
                       if (open) next.add(preset.id);
                       else next.delete(preset.id);
                       return next;
                     });
                    if (open) {
                      void handleSelectPreset(preset.id);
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
                      {isOpen
                        ? <Icon name="arrow-down-s" class="h-4 w-4 text-muted-foreground" />
                        : <Icon name="arrow-right-s" class="h-4 w-4 text-muted-foreground" />}
                      <Text class="text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] min-w-0 flex-1 truncate text-foreground">{preset.name}</Text>
                    </CollapsibleTrigger>

                    <Button
                      variant="ghost"
                      size="xs"
                      class="h-7 w-7 p-0 text-muted-foreground hover:text-status-error"
                      accessibilityLabel={t('settings.openchamber.tunnel.actions.removePresetAria', { name: preset.name })}
                      onPress={() => {
                        void handleRemovePreset(preset.id);
                      }}
                      disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                    >
                      <Icon name="delete-bin" class="size-4" />
                    </Button>
                  </View>

                  <CollapsibleContent class="pt-1.5">
                    <View class="gap-1 px-3 pb-2">
                      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.field.hostnameLabel')} <Text class="font-mono">{preset.hostname}</Text></Text>
                      <Input
                        masked
                        testID={part(`token-${preset.id}`)}
                        value={rowToken}
                        onChange={({ value: nextValue }) => {
                          setManagedRemoteValidationError(null);
                          setSessionTokensByPresetId((prev) => new Map(prev).set(preset.id, nextValue));
                        }}
                        onBlur={() => {
                          const tokenToSave = rowToken.trim();
                          if (!tokenToSave) {
                            return;
                          }
                          void persistManagedRemoteTunnelToken(preset.id, tokenToSave);
                        }}
                        placeholder={hasSavedToken ? t('settings.openchamber.tunnel.field.savedTokenAvailablePlaceholder') : t('settings.openchamber.tunnel.field.pasteTokenPlaceholder')}
                        submitBehavior="submit" class="h-7"
                        disabled={state === 'starting' || state === 'stopping'}
                      />
                      <View class="flex-row items-center justify-end">
                        <Button
                          variant="ghost"
                          size="xs"
                          class="!font-normal"
                          disabled={state === 'starting' || state === 'stopping' || rowToken.trim().length === 0}
                          onPress={() => {
                            void persistManagedRemoteTunnelToken(preset.id, rowToken);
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
          })}
        </View>
      ) : (
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.empty.noManagedRemoteTunnels')}</Text>
      )}

      {isAddingPreset && (
        <View class="bg-tile-inset gap-2 rounded-md p-2">
          <Input
            testID={part("preset-name")}
            value={newPresetName}
            onChange={({ value }) => setNewPresetName(value)}
            placeholder={t('settings.openchamber.tunnel.field.newPresetNamePlaceholder')}
            submitBehavior="submit" class="h-7"
            disabled={isSavingMode || state === 'starting' || state === 'stopping'}
          />
          <Input
            testID={part("preset-hostname")}
            value={newPresetHostname}
            onChange={({ value }) => setNewPresetHostname(value)}
            placeholder={t('settings.openchamber.tunnel.field.newPresetHostnamePlaceholder')}
            submitBehavior="submit" class="h-7"
            disabled={isSavingMode || state === 'starting' || state === 'stopping'}
          />
          <Input
            masked
            testID={part("preset-token")}
            value={newPresetToken}
            onChange={({ value }) => setNewPresetToken(value)}
            placeholder={t('settings.openchamber.tunnel.field.newPresetTokenPlaceholder')}
            submitBehavior="submit" class="h-7"
            disabled={isSavingMode || state === 'starting' || state === 'stopping'}
          />
          {suggestedConnectorPort !== null && (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t('settings.openchamber.tunnel.note.cloudflareConnectorTargetUse')} <Text class="font-mono">http://localhost:{formatInteger(suggestedConnectorPort)}</Text>.
            </Text>
          )}
          <View class="flex-row items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              class="!font-normal"
              onPress={() => {
                void handleSaveNewPreset();
              }}
              disabled={isSavingMode || state === 'starting' || state === 'stopping'}
            >
              <Text>{t('settings.common.actions.saveChanges')}</Text>
            </Button>
            <Button
              variant="ghost"
              size="xs"
              class="!font-normal"
              onPress={() => {
                setIsAddingPreset(false);
                setNewPresetName('');
                setNewPresetHostname('');
                setNewPresetToken('');
              }}
              disabled={isSavingMode || state === 'starting' || state === 'stopping'}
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

      {!selectedPreset && managedRemoteValidationError && (
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{managedRemoteValidationError}</Text>
      )}
    </View>
  );
}

export function ManagedLocalConfig(own: { tunnel: LoadedTunnel; settings: TunnelSettingsActions }) {
  const { tunnel, settings } = own;
  const { part, managedLocalConfigPath, state, isSavingMode, isManagedLocalConfigPathInvalid, managedLocalConfigExtensionError } = tunnel;
  const { handleManagedLocalConfigInputChange, handleManagedLocalConfigInputBlur, handleBrowseManagedLocalConfig, handleManagedLocalConfigClear } = settings;

  return (
    <View class="bg-surface-elevated gap-2 rounded-lg p-3">
      <View class="gap-1.5">
        <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.openchamber.tunnel.field.configurationFile')}</Text>
        <View class="flex-row items-center gap-2">
          <Input
            testID={part("config-path")}
            accessibilityLabel={t('settings.openchamber.tunnel.field.configurationFile')}
            value={managedLocalConfigPath || ''}
            onChange={({ value }) => {
              handleManagedLocalConfigInputChange(value);
            }}
            onBlur={() => {
              void handleManagedLocalConfigInputBlur();
            }}
            placeholder={t('settings.openchamber.tunnel.field.configurationFilePlaceholder')}
            submitBehavior="submit" class="h-7"
            disabled={state === 'starting' || state === 'stopping' || isSavingMode}
          />
          <Button
            variant="outline"
            size="xs"
            class="h-7 w-7 p-0"
            testID={part("browse")}
            accessibilityLabel={t('settings.openchamber.tunnel.actions.browseConfigFileAria')}
            onPress={() => {
              void handleBrowseManagedLocalConfig();
            }}
            disabled={state === 'starting' || state === 'stopping' || isSavingMode}
          >
            <Icon name="folder" class="size-3.5" />
          </Button>
          {managedLocalConfigPath && (
            <Button
              variant="ghost"
              size="xs"
              class="h-7 w-7 p-0"
              testID={part("clear")}
              accessibilityLabel={t('settings.openchamber.tunnel.actions.clearConfigFileAria')}
              onPress={() => {
                void handleManagedLocalConfigClear();
              }}
              disabled={state === 'starting' || state === 'stopping' || isSavingMode}
            >
              <Icon name="close" class="size-3.5" />
            </Button>
          )}
        </View>
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {managedLocalConfigPath
            ? t('settings.openchamber.tunnel.note.customConfigUsed')
            : t('settings.openchamber.tunnel.note.defaultConfigUsed')}
        </Text>
        {isManagedLocalConfigPathInvalid && (
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{managedLocalConfigExtensionError}</Text>
        )}
      </View>
    </View>
  );
}
