import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import {
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsRadioGroup,
  SettingsRadioOption,
  SettingsSection,
  SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { reportSettingsSaveState } from '@/lib/persistence';
import type { ClassifierSource, GeminiDecisionModel } from '@/lib/routing/routingApi';
import { ClassificationTarget, useClassificationStore as useRoutingStore } from './classification-target';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { openExternalUrl } from '@/lib/url';
import { useClassifierSourceName } from './classifierSources';
import { CustomEndpointFields } from './CustomEndpointFields';
import { ClassifierTestButton } from './ClassifierTestButton';
import { SettingsInlineLink } from './JevAccessNote';

const CLASSIFICATION_DOCS_URL = 'https://docs.openchamber.dev/classification-providers/';

interface ClassificationProvidersPageProps {
  titleLeading: React.ReactNode;
  onOpenProvider: (providerId: string) => void;
}

const MissingKeyDescription: React.FC<{ text: string; linkLabel: string; onOpen: () => void }> = ({ text, linkLabel, onOpen }) => (
  <>
    {text}{' '}
    <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <SettingsInlineLink onClick={onOpen}>{linkLabel}</SettingsInlineLink>
    </span>
  </>
);

const GeminiModelField: React.FC = () => {
  const { t } = useI18n();
  const model = useRoutingStore((state) => state.geminiModel);
  const setGeminiModel = useRoutingStore((state) => state.setGeminiModel);
  const [busy, setBusy] = React.useState(false);

  const pick = async (next: GeminiDecisionModel) => {
    if (next === model || busy) return;
    setBusy(true);
    reportSettingsSaveState('saving');
    try {
      await setGeminiModel(next);
      reportSettingsSaveState('saved');
    } catch {
      reportSettingsSaveState('error');
    } finally {
      setBusy(false);
    }
  };

  if (!model) return null;
  const label = t('settings.classification.gemini.model.label');
  return (
    <SettingsFieldRow
      label={label}
      description={t('settings.classification.gemini.model.description')}
      settingsItem="providers.classification.geminiModel"
    >
      <SettingsChipGroup<GeminiDecisionModel>
        aria-label={label}
        value={model}
        onChange={(next) => void pick(next)}
        options={[
          { value: 'gemini-decision-1', label: 'Decision 1', disabled: busy },
          { value: 'gemini-decision-2', label: 'Decision 2', disabled: busy },
        ]}
      />
    </SettingsFieldRow>
  );
};

const GeminiKeyField: React.FC = () => {
  const { t } = useI18n();
  const keyPresent = useRoutingStore((state) => state.geminiKeyPresent);
  const setGeminiKey = useRoutingStore((state) => state.setGeminiKey);
  const clearGeminiKey = useRoutingStore((state) => state.clearGeminiKey);
  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const key = input.trim();
    if (!key) return;
    void run(async () => {
      await setGeminiKey(key);
      setInput('');
    });
  };

  return (
    <>
      <SettingsFieldRow label={t('settings.classification.gemini.key.label')} info={t('settings.classification.gemini.key.info')}>
        <div className="flex w-full min-w-0 items-center gap-2">
          <Input
            type="password"
            autoComplete="off"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') save(); }}
            placeholder={keyPresent ? t('settings.routing.token.replacePlaceholder') : t('settings.routing.token.placeholder')}
            aria-label={t('settings.classification.gemini.key.label')}
            className="h-8 rounded-md px-3 min-w-0 flex-1"
            disabled={busy}
          />
          <Button size="sm" variant="outline" onClick={save} disabled={busy || input.trim().length === 0}>
            {t('settings.routing.token.save')}
          </Button>
          {keyPresent ? (
            <Button size="sm" variant="ghost" onClick={() => void run(clearGeminiKey)} disabled={busy}>
              {t('settings.routing.token.remove')}
            </Button>
          ) : null}
        </div>
      </SettingsFieldRow>
      {error ? <p className={SETTINGS_DESCRIPTION_CLASS}>{error}</p> : null}
    </>
  );
};

export const ClassificationProvidersPage: React.FC<ClassificationProvidersPageProps> = ({ titleLeading, onOpenProvider }) => {
  const { t } = useI18n();
  const available = useRoutingStore((state) => state.available);
  const loaded = useRoutingStore((state) => state.loaded);
  const loadError = useRoutingStore((state) => state.loadError);
  const classifier = useRoutingStore((state) => state.classifier);
  const tokenPresent = useRoutingStore((state) => state.tokenPresent);
  const customEndpoint = useRoutingStore((state) => state.customEndpoint);
  const geminiModel = useRoutingStore((state) => state.geminiModel);
  const machineLocked = useRoutingStore((state) => state.enterpriseMode);
  const hubLocked = useEnterpriseMode();
  const remoteLocked = Boolean(React.useContext(ClassificationTarget).directory) && hubLocked;
  const locked = hubLocked || machineLocked;
  const load = useRoutingStore((state) => state.load);
  const setClassifierSource = useRoutingStore((state) => state.setClassifierSource);
  const setToken = useRoutingStore((state) => state.setToken);
  const clearToken = useRoutingStore((state) => state.clearToken);
  const effectiveName = useClassifierSourceName(classifier?.effective ?? null);

  const [tokenInput, setTokenInput] = React.useState('');
  const [tokenBusy, setTokenBusy] = React.useState(false);
  const [tokenError, setTokenError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void load();
  }, [load]);

  const usable = (source: ClassifierSource) => classifier?.sources.find((entry) => entry.id === source)?.usable === true;

  const pick = async (source: ClassifierSource) => {
    reportSettingsSaveState('saving');
    try {
      await setClassifierSource(source);
      reportSettingsSaveState('saved');
    } catch {
      reportSettingsSaveState('error');
    }
  };

  const handleSaveToken = async () => {
    const token = tokenInput.trim();
    if (!token) return;
    setTokenBusy(true);
    setTokenError(null);
    try {
      await setToken(token);
      setTokenInput('');
    } catch (error) {
      setTokenError(error instanceof Error ? error.message : String(error));
    } finally {
      setTokenBusy(false);
    }
  };

  const handleClearToken = async () => {
    setTokenBusy(true);
    setTokenError(null);
    try {
      await clearToken();
    } catch (error) {
      setTokenError(error instanceof Error ? error.message : String(error));
    } finally {
      setTokenBusy(false);
    }
  };

  const status = locked
    ? (customEndpoint?.pinned ? t('settings.classification.status.enterprisePinned') : t('settings.classification.status.enterprise'))
    : !classifier || classifier.selected === 'off'
    ? null
    : classifier.effective === null
      ? t('settings.classification.status.none')
      : classifier.effective !== classifier.selected && effectiveName
        ? t('settings.classification.status.fallback', { provider: effectiveName })
        : null;

  const promoUsable = usable('zen-promo');
  const zenKeyUsable = usable('zen-key');
  const openrouterUsable = usable('openrouter');
  const vercelUsable = usable('vercel');
  const geminiUsable = usable('gemini');
  const customUsable = usable('custom');

  return (
    <SettingsPageLayout
      title={t('settings.classification.page.title')}
      titleLeading={titleLeading}
      description={(
        <p className={SETTINGS_DESCRIPTION_CLASS}>
          {t('settings.classification.page.description')}{' '}
          <SettingsInlineLink onClick={() => { void openExternalUrl(CLASSIFICATION_DOCS_URL); }}>
            {t('settings.classification.page.docsLink')}
          </SettingsInlineLink>
        </p>
      )}
      showSaveStatus
    >
      {loadError ? <p className={SETTINGS_DESCRIPTION_CLASS}>{t('settings.routing.loadError', { error: loadError })}</p> : null}
      {!loaded ? null : !available || !classifier ? (
        <p className={SETTINGS_DESCRIPTION_CLASS}>{t('settings.classification.unavailable')}</p>
      ) : (
        <>
        <SettingsSection
          title={t('settings.classification.model.title')}
          info={t('settings.classification.model.info')}
          settingsItem="providers.classification"
        >
          <div className={SETTINGS_FIELDS_STACK_CLASS}>
            {status ? <p className={SETTINGS_HELPER_CLASS}>{status}</p> : null}
            <SettingsRadioGroup aria-label={t('settings.classification.model.title')}>
              <SettingsRadioOption
                selected={classifier.selected === 'off'}
                disabled={remoteLocked}
                onSelect={() => void pick('off')}
                label={t('settings.classification.source.off.name')}
                description={t('settings.classification.source.off.description')}
              />
              {locked ? null : (
                <>
                  {promoUsable || classifier.selected === 'zen-promo' ? (
                    <SettingsRadioOption
                      selected={classifier.selected === 'zen-promo'}
                      onSelect={() => void pick('zen-promo')}
                      disabled={!promoUsable}
                      label={t('settings.classification.source.zenPromo.name')}
                      description={promoUsable
                        ? t('settings.classification.source.zenPromo.description')
                        : t('settings.classification.source.zenPromo.unavailable')}
                    />
                  ) : null}
                  <SettingsRadioOption
                    selected={classifier.selected === 'zen-key'}
                    onSelect={() => void pick('zen-key')}
                    disabled={!zenKeyUsable}
                    label={t('settings.classification.source.zenKey.name')}
                    description={zenKeyUsable
                      ? t('settings.classification.source.zenKey.description')
                      : (
                        <MissingKeyDescription
                          text={t('settings.classification.source.zenKey.missing')}
                          linkLabel={t('settings.classification.source.openProvider', { provider: 'OpenCode Zen' })}
                          onOpen={() => onOpenProvider('opencode')}
                        />
                      )}
                  />
                  <SettingsRadioOption
                    selected={classifier.selected === 'openrouter'}
                    onSelect={() => void pick('openrouter')}
                    disabled={!openrouterUsable}
                    label={t('settings.classification.source.openrouter.name')}
                    description={openrouterUsable
                      ? t('settings.classification.source.openrouter.description')
                      : (
                        <MissingKeyDescription
                          text={t('settings.classification.source.openrouter.missing')}
                          linkLabel={t('settings.classification.source.openProvider', { provider: 'OpenRouter' })}
                          onOpen={() => onOpenProvider('openrouter')}
                        />
                      )}
                  />
                  <SettingsRadioOption
                    selected={classifier.selected === 'vercel'}
                    onSelect={() => void pick('vercel')}
                    disabled={!vercelUsable}
                    label={t('settings.classification.source.vercel.name')}
                    description={vercelUsable
                      ? t('settings.classification.source.vercel.description')
                      : (
                        <MissingKeyDescription
                          text={t('settings.classification.source.vercel.missing')}
                          linkLabel={t('settings.classification.source.openProvider', { provider: 'Vercel AI Gateway' })}
                          onOpen={() => onOpenProvider('vercel')}
                        />
                      )}
                  />
                  <SettingsRadioOption
                    selected={classifier.selected === 'gemini'}
                    onSelect={() => void pick('gemini')}
                    disabled={!geminiUsable}
                    label={t('settings.classification.source.gemini.name')}
                    description={geminiUsable
                      ? t('settings.classification.source.gemini.description')
                      : `${t('settings.classification.source.gemini.description')} ${t('settings.classification.source.gemini.missing')}`}
                  />
                  <SettingsRadioOption
                    selected={classifier.selected === 'typesafe'}
                    onSelect={() => void pick('typesafe')}
                    disabled={!tokenPresent}
                    label={t('settings.classification.source.typesafe.name')}
                    description={tokenPresent
                      ? t('settings.classification.source.typesafe.description')
                      : t('settings.classification.source.typesafe.missing')}
                  />
                </>
              )}
              {!locked || customEndpoint?.pinned ? (
                <SettingsRadioOption
                  selected={classifier.selected === 'custom'}
                  onSelect={() => void pick('custom')}
                  disabled={!customUsable || remoteLocked}
                  label={t('settings.classification.source.custom.name')}
                  description={customEndpoint && customUsable
                    ? t('settings.classification.source.custom.description', { url: customEndpoint.url })
                    : t('settings.classification.source.custom.missing')}
                />
              ) : null}
            </SettingsRadioGroup>

            {locked ? null : (
              <SettingsFieldRow
                label={t('settings.routing.token.label')}
                info={t('settings.routing.token.info')}
              >
                <div className="flex w-full min-w-0 items-center gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    value={tokenInput}
                    onChange={(event) => setTokenInput(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void handleSaveToken(); }}
                    placeholder={tokenPresent ? t('settings.routing.token.replacePlaceholder') : t('settings.routing.token.placeholder')}
                    aria-label={t('settings.routing.token.label')}
                    className="h-8 rounded-md px-3 min-w-0 flex-1"
                    disabled={tokenBusy}
                  />
                  <Button size="sm" variant="outline" onClick={() => void handleSaveToken()} disabled={tokenBusy || tokenInput.trim().length === 0}>
                    {t('settings.routing.token.save')}
                  </Button>
                  {tokenPresent ? (
                    <Button size="sm" variant="ghost" onClick={() => void handleClearToken()} disabled={tokenBusy}>
                      {t('settings.routing.token.remove')}
                    </Button>
                  ) : null}
                </div>
              </SettingsFieldRow>
            )}
            {tokenError ? <p className={SETTINGS_DESCRIPTION_CLASS}>{tokenError}</p> : null}
            {locked ? null : <><GeminiKeyField /><GeminiModelField /></>}
            <SettingsFieldRow label={null}>
              <ClassifierTestButton
                key={classifier.effective === 'gemini' ? geminiModel : null}
                disabled={remoteLocked || classifier.effective === null}
              />
            </SettingsFieldRow>
          </div>
        </SettingsSection>
        {!locked || customEndpoint?.pinned ? <CustomEndpointFields /> : null}
        </>
      )}
    </SettingsPageLayout>
  );
};
