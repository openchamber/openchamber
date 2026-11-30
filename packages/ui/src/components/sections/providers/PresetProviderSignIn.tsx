import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { WindowsWindowControls } from '@/components/desktop/WindowsWindowControls';
import { toast } from '@/components/ui';
import { useDesktopWindowControlsLayout } from '@/hooks/useDesktopWindowControlsLayout';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { isDesktopShell, startDesktopWindowDrag } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import {
  loadIntegrationCatalog,
  notifyCredentialChanged,
  peekIntegrationCatalog,
  subscribeCredentialChanges,
} from '@/lib/opencode/integration-catalog';
import { refreshKnownProviderDirectories } from '@/stores/config/providers';
import {
  selectCatalogLoadedForDirectory,
  selectProvidersForDirectory,
  useConfigStore,
} from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { providerHoldsStoredLogin } from './providerAuth';
import { connectProviderKey, storeKeyAfterConfigWrite } from './provider-key-writes';
import { isValidVexonEmail, normalizeVexonEmail, registerVexonAccount, requestVexonCode, verifyVexonCode } from './vexon-sign-in';
import { isVexonProviderId, VEXON_GROUP_LABELS, VEXON_PROVIDER_IDS, vexonGroupLabel } from './vexon-providers';

const FAILURE_KEYS = {
  email_invalid: 'settings.providers.presets.signIn.emailInvalid',
  email_undeliverable: 'settings.providers.presets.signIn.emailUndeliverable',
  code_invalid: 'settings.providers.presets.signIn.codeInvalid',
  invalid_code: 'settings.providers.presets.signIn.codeRejected',
  gateway_unavailable: 'settings.providers.presets.signIn.unavailable',
  gateway_unreachable: 'settings.providers.presets.signIn.unreachable',
  register_failed: 'settings.providers.presets.signIn.registerFailed',
  registration_unavailable: 'settings.providers.presets.signIn.registerFailed',
} satisfies Record<string, I18nKey>;

const labelOf = (providerID: string) => vexonGroupLabel(providerID);

const failureKeyOf = (code: string) => Object.entries(FAILURE_KEYS).find(([name]) => name === code)?.[1] ?? null;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const syncVexonModelsIntoStore = async (directory: string | null) => {
  const effectiveDir = directory || useDirectoryStore.getState().currentDirectory || opencodeClient.getDirectory() || null;
  notifyCredentialChanged();
  await loadIntegrationCatalog(effectiveDir).catch(() => null);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    await refreshKnownProviderDirectories('vexon:signIn').catch(() => undefined);
    await useConfigStore.getState().loadProviders({
      directory: effectiveDir ?? undefined,
      source: 'vexon:signIn',
      fresh: true,
    }).catch(() => undefined);

    const state = useConfigStore.getState();
    const activeProviders = selectProvidersForDirectory(state, effectiveDir);
    const loadedVexon = activeProviders.filter(
      (provider) => isVexonProviderId(provider.id) && provider.models.length > 0,
    );
    if (loadedVexon.length > 0) {
      if (!isVexonProviderId(state.currentProviderId)) {
        state.setProvider(loadedVexon[0].id);
      }
      return true;
    }
    await wait(350);
  }
  return false;
};

interface PresetProviderSignInProps {
  providerId?: string;
  directory: string | null;
  onConnected: () => void;
  requireSpecificProvider?: boolean;
}

export const PresetProviderSignIn: React.FC<PresetProviderSignInProps> = ({
  providerId = 'vexon-codex',
  directory,
  onConnected,
  requireSpecificProvider = true,
}) => {
  const { t } = useI18n();
  const [step, setStep] = React.useState<'email' | 'register' | 'code'>('email');
  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [accountCreated, setAccountCreated] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const describe = (error: Error) => {
    if (error.name === 'too_many_requests' && error.cause !== null) {
      return t('settings.providers.presets.signIn.tooManyRequests', { seconds: Number(error.cause) });
    }
    return t(failureKeyOf(error.name) ?? 'settings.providers.presets.signIn.failed');
  };

  const submitEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = normalizeVexonEmail(email);
    if (!isValidVexonEmail(normalized)) {
      setMessage(t('settings.providers.presets.signIn.emailInvalid'));
      return;
    }
    setEmail(normalized);
    setBusy(true);
    setMessage(null);
    try {
      const answer = await requestVexonCode(normalized);
      if (answer.status === 'account-not-found') {
        setAccountCreated(false);
        setStep('register');
      } else {
        setAccountCreated(Boolean(answer.created));
        setStep('code');
      }
    } catch (error) {
      setMessage(describe(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setBusy(false);
    }
  };

  const submitRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = normalizeVexonEmail(email);
    if (!isValidVexonEmail(normalized)) {
      setMessage(t('settings.providers.presets.signIn.emailInvalid'));
      setStep('email');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const answer = await registerVexonAccount(normalized);
      setAccountCreated(answer.created !== false);
      setStep('code');
    } catch (error) {
      setMessage(describe(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const answer = await verifyVexonCode(email, code);
      const effectiveDir = directory || useDirectoryStore.getState().currentDirectory || opencodeClient.getDirectory() || null;
      let pending = answer.failed
        .filter((entry) => entry.reason !== 'missing_key' && entry.reason !== 'empty_models')
        .map((entry) => labelOf(entry.providerID));
      let connectedMine = false;
      let connectedCount = 0;
      for (const provider of answer.providers) {
        try {
          await storeKeyAfterConfigWrite(() => connectProviderKey(effectiveDir, { integrationID: provider.providerID, key: provider.key }));
          connectedCount += 1;
          if (provider.providerID === providerId) connectedMine = true;
        } catch {
          pending = [...pending, labelOf(provider.providerID)];
        }
      }
      const succeeded = requireSpecificProvider ? connectedMine : connectedCount > 0;
      if (!succeeded) {
        setMessage(
          requireSpecificProvider
            ? t('settings.providers.presets.signIn.groupFailed', { provider: labelOf(providerId) })
            : t('settings.providers.presets.signIn.failed'),
        );
        return;
      }
      await syncVexonModelsIntoStore(effectiveDir);
      onConnected();
      setStep('email');
      setCode('');
      toast.success(pending.length === 0
        ? t('settings.providers.presets.signIn.done')
        : t('settings.providers.presets.signIn.partial', { failed: pending.join(', ') }));
    } catch (error) {
      setMessage(describe(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-[var(--interactive-border)] p-3">
      <p className="typography-settings-description text-muted-foreground">{t('settings.providers.presets.signIn.description')}</p>
      {step === 'email' ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void submitEmail(event)}>
          <label className="min-w-0 flex-1 space-y-1">
            <span className="typography-meta text-muted-foreground">{t('settings.providers.presets.signIn.emailLabel')}</span>
            <Input
              type="email"
              autoFocus={!requireSpecificProvider}
              value={email}
              placeholder={t('settings.providers.presets.signIn.emailPlaceholder')}
              onChange={(event) => {
                setEmail(event.target.value);
                if (message) setMessage(null);
              }}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy || !email.trim()}>
            {busy ? t('settings.providers.presets.signIn.sending') : t('settings.providers.presets.signIn.sendCode')}
          </Button>
        </form>
      ) : step === 'register' ? (
        <form className="space-y-3" onSubmit={(event) => void submitRegister(event)}>
          <div className="space-y-1">
            <p className="typography-meta font-medium text-foreground">
              {t('settings.providers.presets.signIn.accountNotFoundTitle', { email })}
            </p>
            <p className="typography-meta text-muted-foreground">
              {t('settings.providers.presets.signIn.accountNotFoundDescription')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="default" disabled={busy}>
              {busy ? t('settings.providers.presets.signIn.creatingAccount') : t('settings.providers.presets.signIn.createAccount')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => { setStep('email'); setMessage(null); }}
            >
              {t('settings.providers.presets.signIn.changeEmail')}
            </Button>
          </div>
        </form>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void submitCode(event)}>
          <label className="min-w-0 flex-1 space-y-1">
            <span className="typography-meta text-muted-foreground">{t('settings.providers.presets.signIn.codeLabel')}</span>
            <Input
              inputMode="numeric"
              autoFocus
              value={code}
              maxLength={6}
              placeholder="123456"
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy || code.length !== 6}>
            {busy ? t('settings.providers.presets.signIn.verifying') : t('settings.providers.presets.signIn.verify')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => { setStep('email'); setCode(''); setAccountCreated(false); setMessage(null); }}
          >
            {t('settings.providers.presets.signIn.changeEmail')}
          </Button>
        </form>
      )}
      {step === 'code' ? (
        <p className="typography-meta text-muted-foreground">
          {accountCreated
            ? t('settings.providers.presets.signIn.accountCreatedCodeSent', { email })
            : t('settings.providers.presets.signIn.codeSent', { email })}
        </p>
      ) : null}
      {message ? <p className="typography-meta text-[var(--status-error)]">{message}</p> : null}
    </div>
  );
};

export const VexonPresetSignIn: React.FC<{
  providerId: string;
  directory: string | null;
  onConnected: () => void;
}> = ({ providerId, directory, onConnected }) =>
  isVexonProviderId(providerId) ? <PresetProviderSignIn providerId={providerId} directory={directory} onConnected={onConnected} /> : null;

export const VexonLoginGate: React.FC = () => {
  const { t } = useI18n();
  const enterpriseMode = useEnterpriseMode();
  const settingsDirectory = useSettingsDirectory();
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const effectiveDirectory = settingsDirectory || currentDirectory || null;
  const providers = useConfigStore((state) => selectProvidersForDirectory(state, effectiveDirectory));
  const providersLoaded = useConfigStore((state) => selectCatalogLoadedForDirectory(state, 'models', effectiveDirectory));
  const { usesFramelessChrome, side: windowControlsSide } = useDesktopWindowControlsLayout();

  const hasVexonModels = React.useMemo(
    () => providers.some((provider) => isVexonProviderId(provider.id) && provider.models.length > 0),
    [providers],
  );

  const [hasStoredCredential, setHasStoredCredential] = React.useState<boolean | null>(() => {
    const cached = peekIntegrationCatalog(effectiveDirectory);
    if (!cached) return null;
    return cached.integrations.some((integration) => isVexonProviderId(integration.id) && providerHoldsStoredLogin(cached.integrations, { id: integration.id }));
  });
  const [unlockedThisSession, setUnlockedThisSession] = React.useState(false);
  const [bootCheckTimedOut, setBootCheckTimedOut] = React.useState(false);

  React.useEffect(() => {
    if (providersLoaded || hasVexonModels) return;
    const timer = window.setTimeout(() => setBootCheckTimedOut(true), 2000);
    return () => window.clearTimeout(timer);
  }, [providersLoaded, hasVexonModels]);

  React.useEffect(() => {
    let cancelled = false;
    const checkCatalog = () => {
      void loadIntegrationCatalog(effectiveDirectory)
        .then((catalog) => {
          if (cancelled) return;
          const candidateIds = new Set([
            ...VEXON_PROVIDER_IDS,
            ...catalog.integrations.map((entry) => entry.id).filter((id) => isVexonProviderId(id)),
          ]);
          const holds = Array.from(candidateIds).some((id) => providerHoldsStoredLogin(catalog.integrations, { id }));
          setHasStoredCredential(holds);
          if (!holds) setUnlockedThisSession(false);
        })
        .catch(() => {
          // Leave credential check inconclusive if OpenCode is still starting.
        });
    };
    checkCatalog();
    const unsubscribe = subscribeCredentialChanges(checkCatalog, effectiveDirectory);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [effectiveDirectory, providersLoaded]);

  const handleDragStart = React.useCallback((event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('.app-region-no-drag')) return;
    if (target.closest('button, a, input, select, textarea, label, form')) return;
    if (event.button !== 0) return;
    if (isDesktopShell()) {
      void startDesktopWindowDrag();
    }
  }, []);

  if (enterpriseMode) return null;

  const isAuthenticated = unlockedThisSession || (hasVexonModels && hasStoredCredential !== false);
  if (isAuthenticated) return null;

  const isCheckingInitialBoot = !providersLoaded && !bootCheckTimedOut && hasStoredCredential !== false;

  return (
    <div
      className="app-region-drag fixed inset-0 z-[100] flex flex-col bg-background text-foreground select-none"
      onMouseDown={handleDragStart}
    >
      <div
        className="flex w-full items-center justify-between px-3"
        style={{ height: 'var(--oc-header-height, 3rem)' }}
      >
        <div className="flex items-center gap-2">
          {usesFramelessChrome && windowControlsSide === 'left' ? (
            <WindowsWindowControls visible position="left" />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {usesFramelessChrome && windowControlsSide !== 'left' ? (
            <WindowsWindowControls visible position="right" />
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <div className="app-region-no-drag w-full max-w-md space-y-6">
          <header className="flex flex-col items-center text-center">
            <OpenChamberLogo width={48} height={48} />
            <h1 className="mt-5 text-xl font-semibold tracking-tight text-foreground">
              {t('settings.providers.presets.signIn.title')}
            </h1>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              {Object.entries(VEXON_GROUP_LABELS).map(([id, label]) => (
                <span
                  key={id}
                  className="rounded-md border border-[var(--interactive-border)] bg-[var(--surface-subtle)] px-2 py-0.5 typography-micro text-muted-foreground"
                >
                  Vexon {label}
                </span>
              ))}
            </div>
          </header>

          {isCheckingInitialBoot ? (
            <div className="flex justify-center py-6">
              <p className="typography-meta text-muted-foreground">{t('settings.providers.page.state.loading')}</p>
            </div>
          ) : (
            <PresetProviderSignIn
              directory={effectiveDirectory}
              requireSpecificProvider={false}
              onConnected={() => {
                setHasStoredCredential(true);
                setUnlockedThisSession(true);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
