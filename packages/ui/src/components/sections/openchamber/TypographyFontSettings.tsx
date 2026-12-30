import React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Icon } from '@/components/icon/Icon';
import {
  SettingsTwoColumn,
  SettingsStackedField,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_SELECT_TRIGGER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { HostedFontManager } from './HostedFontManager';
import { useFontPreferences } from '@/hooks/useFontPreferences';
import { useI18n } from '@/lib/i18n';
import {
  CODE_FONT_OPTIONS,
  CUSTOM_FONT_ID,
  DEFAULT_MONO_FONT,
  DEFAULT_UI_FONT,
  fontOptionLabel,
  hostedFontId,
  hostedFontOption,
  UI_FONT_OPTIONS,
  type MonoFontOption,
  type UiFontOption,
} from '@/lib/fontOptions';
import type { HostedFont } from '@/lib/api/hosted-fonts';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';

interface TypographyFontSettingsProps {
  showInterface: boolean;
  showCode: boolean;
}

export const TypographyFontSettings: React.FC<TypographyFontSettingsProps> = ({ showInterface, showCode }) => {
  const { t } = useI18n();
  const { uiFont, monoFont } = useFontPreferences();
  const setUiFont = useUIStore((state) => state.setUiFont);
  const setMonoFont = useUIStore((state) => state.setMonoFont);
  const customUiFont = useUIStore((state) => state.customUiFont);
  const customMonoFont = useUIStore((state) => state.customMonoFont);
  const setCustomUiFont = useUIStore((state) => state.setCustomUiFont);
  const setCustomMonoFont = useUIStore((state) => state.setCustomMonoFont);
  const webFontsBlocked = useEnterpriseMode();
  const [hostedFonts, setHostedFonts] = React.useState<HostedFont[]>([]);
  const handleHostedFontsChange = React.useCallback((fonts: HostedFont[]) => setHostedFonts(fonts), []);
  const uiHostedId = hostedFontId(uiFont);
  const monoHostedId = hostedFontId(monoFont);
  const uiLabel = uiHostedId
    ? hostedFonts.find((font) => font.id === uiHostedId)?.family ?? t('settings.openchamber.visual.hostedFonts.serverFont')
    : uiFont === CUSTOM_FONT_ID
      ? t('settings.openchamber.visual.field.customFont')
      : fontOptionLabel(UI_FONT_OPTIONS.find((option) => option.id === uiFont), t);
  const monoLabel = monoHostedId
    ? hostedFonts.find((font) => font.id === monoHostedId)?.family ?? t('settings.openchamber.visual.hostedFonts.serverFont')
    : monoFont === CUSTOM_FONT_ID
      ? t('settings.openchamber.visual.field.customFont')
      : fontOptionLabel(CODE_FONT_OPTIONS.find((option) => option.id === monoFont), t);

  const serverGroup = hostedFonts.length > 0 ? (
    <SelectGroup>
      <SelectLabel>{t('settings.openchamber.visual.hostedFonts.serverGroup')}</SelectLabel>
      {hostedFonts.map((font) => <SelectItem key={font.id} value={hostedFontOption(font.id)}>{font.family}</SelectItem>)}
    </SelectGroup>
  ) : null;

  return (
    <>
      <SettingsTwoColumn>
        {showInterface ? (
          <SettingsStackedField
            label={t('settings.openchamber.visual.field.interfaceFont')}
            description={uiFont === CUSTOM_FONT_ID ? t('settings.openchamber.visual.field.customFontHint') : undefined}
            descriptionPlacement="after"
            settingsItem="appearance.interface-font-size"
            controlClassName="w-full flex-wrap"
          >
            <Select<UiFontOption> value={uiFont} onValueChange={setUiFont}>
              <SelectTrigger aria-label={t('settings.openchamber.visual.field.selectInterfaceFontAria')} className={SETTINGS_SELECT_TRIGGER_CLASS}>
                <SelectValue>{uiLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>{t('settings.openchamber.visual.hostedFonts.builtInGroup')}</SelectLabel>
                  {UI_FONT_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id} disabled={webFontsBlocked && Boolean(option.source)}>
                      <span style={{ fontFamily: option.stack }}>{fontOptionLabel(option, t)}</span>
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_FONT_ID}>{t('settings.openchamber.visual.field.customFont')}</SelectItem>
                </SelectGroup>
                {serverGroup}
              </SelectContent>
            </Select>
            <Button size="sm" type="button" variant="ghost" onClick={() => setUiFont(DEFAULT_UI_FONT)} disabled={uiFont === DEFAULT_UI_FONT} className={SETTINGS_ICON_BUTTON_CLASS} aria-label={t('settings.openchamber.visual.actions.resetInterfaceFontAria')} title={t('settings.common.actions.reset')}>
              <Icon name="restart" className="h-3.5 w-3.5" />
            </Button>
            {uiFont === CUSTOM_FONT_ID ? (
              <Input value={customUiFont} onChange={(event) => setCustomUiFont(event.target.value)} placeholder={t('settings.openchamber.visual.field.customFontPlaceholder')} aria-label={t('settings.openchamber.visual.field.customFontAria')} spellCheck={false} autoComplete="off" className="basis-full" />
            ) : null}
          </SettingsStackedField>
        ) : null}
        {showCode ? (
          <SettingsStackedField label={t('settings.openchamber.visual.field.codeFont')} description={monoFont === CUSTOM_FONT_ID ? t('settings.openchamber.visual.field.customFontHint') : undefined} descriptionPlacement="after" controlClassName="w-full flex-wrap">
            <Select<MonoFontOption> value={monoFont} onValueChange={setMonoFont}>
              <SelectTrigger aria-label={t('settings.openchamber.visual.field.selectCodeFontAria')} className={SETTINGS_SELECT_TRIGGER_CLASS}>
                <SelectValue>{monoLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>{t('settings.openchamber.visual.hostedFonts.builtInGroup')}</SelectLabel>
                  {CODE_FONT_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id} disabled={webFontsBlocked && Boolean(option.source)}>
                      <span style={{ fontFamily: option.stack }}>{fontOptionLabel(option, t)}</span>
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_FONT_ID}>{t('settings.openchamber.visual.field.customFont')}</SelectItem>
                </SelectGroup>
                {serverGroup}
              </SelectContent>
            </Select>
            <Button size="sm" type="button" variant="ghost" onClick={() => setMonoFont(DEFAULT_MONO_FONT)} disabled={monoFont === DEFAULT_MONO_FONT} className={SETTINGS_ICON_BUTTON_CLASS} aria-label={t('settings.openchamber.visual.actions.resetCodeFontAria')} title={t('settings.common.actions.reset')}>
              <Icon name="restart" className="h-3.5 w-3.5" />
            </Button>
            {monoFont === CUSTOM_FONT_ID ? (
              <Input value={customMonoFont} onChange={(event) => setCustomMonoFont(event.target.value)} placeholder={t('settings.openchamber.visual.field.customFontPlaceholder')} aria-label={t('settings.openchamber.visual.field.customFontAria')} spellCheck={false} autoComplete="off" className="basis-full" />
            ) : null}
          </SettingsStackedField>
        ) : null}
      </SettingsTwoColumn>
      {webFontsBlocked ? <p className={SETTINGS_HELPER_CLASS}>{t('settings.openchamber.visual.field.webFontsEnterprise')}</p> : null}
      <HostedFontManager onFontsChange={handleHostedFontsChange} />
    </>
  );
};
