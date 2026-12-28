import React from 'react';
import type { IntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsProjectSelector } from '@/components/sections/shared/SettingsProjectSelector';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { Icon } from '@/components/icon/Icon';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import type { Model, Provider } from '@/lib/opencode/model';
import {
  SETTINGS_CARD_GRID_CLASS,
  SettingsAddCard,
  SettingsCard,
  SettingsCardChip,
  SettingsCardPill,
  SettingsCardToolbar,
  type SettingsCardTone,
} from '@/components/sections/shared/SettingsCards';
import { isHarnessProviderId } from '@/lib/harness/adapt';
import { getProviderCardStatus, readProviderApiKeySetting, usesMachineCredentials, type ProviderCardStatus } from './providerAuth';
import { SETTINGS_CALLOUT_TITLE_CLASS, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useEnterpriseMode, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { MachineCredentialLock } from '@/hooks/useMachineSettingsSupport';
import { useClassificationStore } from '@/components/sections/classification/classification-target';
import { openExternalUrl } from '@/lib/url';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { listBlockedProviders, useProviderPolicyConfig, type DisabledProviderList } from './providerPolicy';

const PROVIDER_POLICIES_DOCS_URL = 'https://opencode.ai/v2/docs/policies/';

const EnterpriseProvidersNotice: React.FC<{ restricted: boolean | null }> = ({ restricted }) => {
  const { t } = useI18n();
  const organization = useEnterprisePolicyStore((state) => state.organization);
  const policyUnreadable = useEnterprisePolicyStore((state) => state.policyError !== null);
  const warning = restricted === false;
  const policyLink = (
    <SettingsInlineLink onClick={() => { void openExternalUrl(PROVIDER_POLICIES_DOCS_URL); }}>
      {t('settings.providers.enterprisePolicyLink')}
    </SettingsInlineLink>
  );

  return (
    <div
      className={cn(
        'mb-4 flex items-start gap-2 rounded-lg p-3',
        warning
          ? 'bg-[color-mix(in_srgb,var(--status-warning)_8%,transparent)]'
          : 'bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)]',
      )}
    >
      <Icon
        name={warning ? 'error-warning' : 'information'}
        className={cn('mt-0.5 size-4 shrink-0', warning ? 'text-[var(--status-warning)]' : 'text-[var(--status-info)]')}
      />
      <div className="min-w-0 space-y-1.5">
        <p className={SETTINGS_CALLOUT_TITLE_CLASS}>{t('settings.providers.enterpriseTitle')}</p>
        {organization ? (
          <p className="typography-meta text-foreground">{t('settings.providers.enterpriseManagedBy', { organization })}</p>
        ) : null}
        {policyUnreadable ? (
          <p className="typography-meta text-foreground">{t('settings.providers.enterprisePolicyUnreadable')}</p>
        ) : null}
        <p className="typography-meta text-muted-foreground">{t('settings.providers.enterpriseMode')}</p>
        {warning ? (
          <p className="typography-meta text-foreground">
            {t('settings.providers.enterprisePolicyMissing')}{' '}{policyLink}
          </p>
        ) : null}
      </div>
    </div>
  );
};

const ClassificationCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { t } = useI18n();
  const available = useClassificationStore((state) => state.available);
  const jevAvailable = useClassificationStore((state) => state.jevAvailable);
  const off = useClassificationStore((state) => state.classifier?.selected === 'off');
  if (!available) return null;
  return (
    <SettingsCard
      icon={<ProviderLogo providerId="typesafe" className="size-5" />}
      title={t('settings.classification.page.title')}
      subtitle="jev"
      badges={(
        <SettingsCardPill tone={jevAvailable ? 'success' : off ? 'neutral' : 'warning'}>
          {jevAvailable
            ? t('settings.classification.card.ready')
            : off ? t('settings.classification.card.off') : t('settings.classification.card.notSetUp')}
        </SettingsCardPill>
      )}
      footer={<span className="min-w-0 truncate">{t('settings.classification.card.usedFor')}</span>}
      onOpen={onOpen}
    />
  );
};

type GridProvider = Provider & { models: Model[] };

const BILLING_KEY_BY_PROVIDER = new Map<string, I18nKey>([
  ['opencode', 'settings.providers.card.billing.payPerUse'],
  ['opencode-go', 'settings.providers.card.billing.subscription'],
]);

const revealDisabledProvider = (row: HTMLDivElement | null) => {
  row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
};

interface ProviderGridProps {
  providers: readonly GridProvider[];
  catalog: IntegrationCatalog | null;
  directory: string | null;
  runtimeKey: string;
  reloadRevision: number;
  onSelect: (providerId: string) => void;
  onConnect: () => void;
  onOpenClassification: () => void;
  disabledProviders: DisabledProviderList;
  toggleLockReason?: string;
  requestedProviderId?: string;
  onEnableProvider: (providerId: string) => void;
}

const useProjectProviderIds = (providers: readonly GridProvider[], directory: string | null): ReadonlySet<string> => {
  const [projectIds, setProjectIds] = React.useState<ReadonlySet<string>>(() => new Set());

  React.useEffect(() => {
    let cancelled = false;
    const query = directory ? `?directory=${encodeURIComponent(directory)}` : '?machineOnly=1';
    void Promise.all(providers.filter((provider) => !isHarnessProviderId(provider.id)).map(async (provider) => {
      try {
        const response = await runtimeFetch(`/api/provider/${encodeURIComponent(provider.id)}/source${query}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) return null;
        const payload = await response.json().catch(() => null);
        const sources = payload?.sources ?? payload?.data?.sources;
        return sources?.project?.exists === true ? provider.id : null;
      } catch {
        return null;
      }
    })).then((ids) => {
      if (!cancelled) setProjectIds(new Set(ids.filter((id): id is string => id !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [directory, providers]);

  return projectIds;
};

const StatusPill: React.FC<{ status: ProviderCardStatus }> = ({ status }) => {
  const { t } = useI18n();
  let label: string;
  switch (status.kind) {
    case 'reauthNeeded': label = t('settings.providers.card.status.reauthNeeded'); break;
    case 'accounts': label = t('settings.providers.card.status.accounts', { count: status.count }); break;
    case 'connected': label = t('settings.providers.card.status.connected'); break;
    case 'noModels': label = t('settings.providers.card.status.noModels'); break;
    case 'environment': label = t('settings.providers.card.status.environment'); break;
    case 'signInNeeded': label = t('settings.providers.card.status.signInNeeded'); break;
  }
  const tone: SettingsCardTone = status.kind === 'signInNeeded' || status.kind === 'reauthNeeded' || status.kind === 'noModels'
    ? 'warning'
    : status.kind === 'environment'
      ? 'neutral'
      : 'success';
  return <SettingsCardPill tone={tone}>{label}</SettingsCardPill>;
};

export const ProviderGrid: React.FC<ProviderGridProps> = ({ providers, catalog, directory, runtimeKey, reloadRevision, onSelect, onConnect, onOpenClassification, disabledProviders, requestedProviderId, onEnableProvider, toggleLockReason }) => {
  const { t } = useI18n();
  const [query, setQuery] = React.useState('');
  const integrations = catalog?.integrations ?? null;
  const policyConfig = useProviderPolicyConfig(directory, runtimeKey, reloadRevision);
  const blocked = React.useMemo(() => listBlockedProviders(policyConfig, catalog, providers, disabledProviders),
    [policyConfig, catalog, providers, disabledProviders]);
  const projectIds = useProjectProviderIds(providers, directory);
  const alphabetical = React.useMemo(() => [...providers].sort((a, b) =>
    (a.name || a.id).localeCompare(b.name || b.id, undefined, { sensitivity: 'base' })), [providers]);
  const filtered = rankByQuery(alphabetical, query, (provider) => [provider.name || provider.id, provider.id]);
  const filteredBlocked = rankByQuery(blocked, query, (provider) => [provider.name, provider.id]);
  const hasProviders = providers.length > 0 || blocked.length > 0;
  const hasQuery = query.trim().length > 0;
  const locked = useEnterpriseMode();
  const machineLock = React.useContext(MachineCredentialLock);

  return (
    <SettingsPageLayout
      title={t('settings.page.providers.title')}
      namedBySidebar
      className="[&>section:first-of-type]:pt-8"
    >
      {locked ? (
        <EnterpriseProvidersNotice
          restricted={policyConfig?.policies.some((policy) => policy.effect === 'deny') ?? null}
        />
      ) : null}
      {machineLock && <p className="typography-meta text-muted-foreground">{machineLock}: {t('settings.providers.enterpriseMode')}</p>}
      <SettingsCardToolbar
        search={hasProviders ? { value: query, onChange: setQuery, placeholder: t('settings.providers.grid.searchPlaceholder') } : null}
        actions={<SettingsProjectSelector className="min-w-0 w-56" />}
      />

      {!hasProviders ? (
        <p className="py-6 typography-meta text-muted-foreground">{t('settings.providers.grid.empty')}</p>
      ) : filtered.length === 0 && filteredBlocked.length === 0 ? (
        <p className="py-6 typography-meta text-muted-foreground">{t('settings.providers.grid.noMatches', { query: query.trim() })}</p>
      ) : null}

      {filteredBlocked.length > 0 ? (
        <SettingsSection title={t('settings.providers.blocked.title')} className="pb-6" contentClassName="space-y-3">
          <ul className="space-y-3">
            {filteredBlocked.map(({ id, name, policy }) => (
              <li key={id} className="space-y-1 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-x-2">
                  <bdi className="typography-ui-label font-medium text-foreground">{name}</bdi>
                  {name !== id ? <code dir="ltr" className="typography-meta text-muted-foreground">{id}</code> : null}
                </div>
                <p className="typography-meta text-muted-foreground">
                  {policy.path ? <bdi dir="ltr">{policy.path}</bdi> : t('settings.providers.blocked.sourceUnavailable')}
                </p>
                <p className="typography-meta text-muted-foreground">
                  <code dir="ltr">{`provider.use ${JSON.stringify(policy.resource)} → ${policy.effect}`}</code>
                </p>
              </li>
            ))}
          </ul>
          <div className="typography-meta">
            <SettingsInlineLink onClick={() => { void openExternalUrl(PROVIDER_POLICIES_DOCS_URL); }}>
              {t('settings.providers.blocked.docs')}
            </SettingsInlineLink>
          </div>
        </SettingsSection>
      ) : null}

      <div className={SETTINGS_CARD_GRID_CLASS}>
        {hasQuery || locked || machineLock ? null : (
          <SettingsAddCard
            label={t('settings.providers.grid.connect')}
            hint={t('settings.providers.grid.connectHint')}
            onClick={onConnect}
          />
        )}
        {!hasQuery ? <ClassificationCard onOpen={onOpenClassification} /> : null}
        {filtered.map((provider) => {
          const status = getProviderCardStatus({
            integrations,
            providerId: provider.id,
            optionsApiKey: readProviderApiKeySetting(provider),
            machineCredentials: usesMachineCredentials(provider),
            noModels: provider.models.length === 0,
          });
          const billingKey = BILLING_KEY_BY_PROVIDER.get(provider.id);
          return (
            <SettingsCard
              key={provider.id}
              icon={<ProviderLogo providerId={provider.id} className="size-5" />}
              title={provider.name || provider.id}
              description={billingKey ? t(billingKey) : undefined}
              badges={status ? <StatusPill status={status} /> : null}
              footer={(
                <>
                  <span className="inline-flex items-center gap-1" aria-label={t('settings.providers.card.models', { count: provider.models.length })}>
                    <Icon name="stack" className="size-3.5 opacity-70" aria-hidden />
                    <span className="tabular-nums">{provider.models.length}</span>
                  </span>
                  {projectIds.has(provider.id) ? <SettingsCardChip>{t('settings.providers.card.source.project')}</SettingsCardChip> : null}
                </>
              )}
              onOpen={() => onSelect(provider.id)}
            />
          );
        })}
      </div>

      {disabledProviders.ids.length > 0 ? (
        <SettingsSection title={t('settings.providers.disabled.title')} info={t('settings.providers.disabled.info')}>
          <div className="space-y-1">
            {disabledProviders.ids.map((providerId) => (
              <div
                key={providerId}
                ref={providerId === requestedProviderId ? revealDisabledProvider : undefined}
                data-settings-search-highlight={providerId === requestedProviderId ? 'true' : undefined}
                className="flex items-center gap-2 py-1"
              >
                <ProviderLogo providerId={providerId} className="size-4 shrink-0 opacity-60" />
                <span className="min-w-0 flex-1 truncate typography-ui-label text-muted-foreground">{providerId}</span>
                <Button size="sm" variant="outline" disabled={Boolean(toggleLockReason)} title={toggleLockReason} onClick={() => onEnableProvider(providerId)}>
                  {t('settings.providers.disabled.enable')}
                </Button>
              </div>
            ))}
          </div>
          {toggleLockReason ? <p className="typography-meta text-muted-foreground">{toggleLockReason}</p> : null}
        </SettingsSection>
      ) : null}
    </SettingsPageLayout>
  );
};
