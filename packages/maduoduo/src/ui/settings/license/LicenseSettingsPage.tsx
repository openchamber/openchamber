import React from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { requestFileAccess } from '@/lib/desktop';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { isChannelBuild } from '@maduoduo/ui/build-profile';

type LicenseState = 'valid' | 'invalid' | 'expired' | 'missing' | 'unavailable';

type LicenseSnapshot = {
  license?: { state?: LicenseState; code?: string | null; expiresAt?: string | null };
  quota?: { started?: number };
  limit?: number;
};

type SelectedLicense = { name: string; path?: string; content?: string };

const SUPPORTED_LICENSE_FILE = /\.(license|lic|txt)$/i;
const MAX_LICENSE_BYTES = 2 * 1024 * 1024;

const downloadFingerprint = (fingerprint: string) => {
  const blob = new Blob([`${fingerprint}\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'fingerprint_info.txt';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

const readResponseError = async (response: Response, fallback: string): Promise<string> => {
  try {
    const payload: { error?: unknown } = await response.json();
    return typeof payload.error === 'string' && payload.error.trim() ? payload.error : fallback;
  } catch {
    return fallback;
  }
};

export const LicenseSettingsPage: React.FC = () => {
  const { t, locale } = useI18n();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [snapshot, setSnapshot] = React.useState<LicenseSnapshot | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [busy, setBusy] = React.useState<'refresh' | 'fingerprint' | 'import' | null>(null);
  const [selectedLicense, setSelectedLicense] = React.useState<SelectedLicense | null>(null);
  const [verificationError, setVerificationError] = React.useState('');
  const [isDragging, setIsDragging] = React.useState(false);
  const [fingerprintGenerated, setFingerprintGenerated] = React.useState(false);
  const [isExtending, setIsExtending] = React.useState(false);

  const refresh = React.useCallback(async (showError = true) => {
    setBusy((current) => current ?? 'refresh');
    try {
      const response = await runtimeFetch('/api/license/status');
      if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.loadFailed')));
      setSnapshot(await response.json());
      setLoadError('');
    } catch (error) {
      if (showError) setLoadError(error instanceof Error ? error.message : t('settings.license.loadFailed'));
    } finally {
      setBusy((current) => (current === 'refresh' ? null : current));
    }
  }, [t]);

  React.useEffect(() => {
    void refresh();
    const refreshQuietly = () => void refresh(false);
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'license-updated') refreshQuietly();
    });
    window.addEventListener('focus', refreshQuietly);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refreshQuietly);
    };
  }, [refresh]);

  const resetImport = () => {
    setSelectedLicense(null);
    setVerificationError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const generateFingerprint = async () => {
    setBusy('fingerprint');
    try {
      const response = await runtimeFetch('/api/license/fingerprint');
      if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.fingerprintFailed')));
      const payload: { fingerprint?: unknown } = await response.json();
      const fingerprint = typeof payload.fingerprint === 'string' ? payload.fingerprint.trim() : '';
      if (!fingerprint) throw new Error(t('settings.license.fingerprintFailed'));
      downloadFingerprint(fingerprint);
      setFingerprintGenerated(true);
      toast.success(t('settings.license.fingerprintSuccess'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.license.fingerprintFailed'));
    } finally {
      setBusy(null);
    }
  };

  const validateFileName = (name: string) => {
    if (!SUPPORTED_LICENSE_FILE.test(name)) {
      setVerificationError(t('settings.license.unsupportedFile'));
      toast.error(t('settings.license.unsupportedFile'));
      return false;
    }
    return true;
  };

  const selectBrowserFile = async (file: File) => {
    if (!validateFileName(file.name)) return;
    if (file.size > MAX_LICENSE_BYTES) {
      setVerificationError(t('settings.license.fileTooLarge'));
      toast.error(t('settings.license.fileTooLarge'));
      return;
    }
    setSelectedLicense({ name: file.name, content: await file.text() });
    setVerificationError('');
  };

  const selectLicense = async () => {
    if (busy) return;
    const picked = await requestFileAccess({
      filters: [{ name: 'License', extensions: ['license', 'lic', 'txt'] }],
    });
    if (picked.success && picked.path) {
      if (!validateFileName(picked.path)) return;
      setSelectedLicense({ name: picked.path.split(/[\\/]/).pop() || picked.path, path: picked.path });
      setVerificationError('');
      return;
    }
    fileInputRef.current?.click();
  };

  const dropLicense = async (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (busy) return;
    const file = event.dataTransfer.files[0];
    if (!file) return;
    await selectBrowserFile(file);
  };

  const importLicense = async () => {
    if (!selectedLicense || busy) return;
    setBusy('import');
    setVerificationError('');
    try {
      const body = selectedLicense.path
        ? { path: selectedLicense.path }
        : { name: selectedLicense.name, content: selectedLicense.content };
      const response = await runtimeFetch('/api/license/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.verifyFailed')));
      await refresh(false);
      toast.success(isExtending ? t('settings.license.extendSuccess') : t('settings.license.importSuccess'));
      resetImport();
      setIsExtending(false);
    } catch (error) {
      setVerificationError(error instanceof Error ? error.message : t('settings.license.verifyFailed'));
    } finally {
      setBusy(null);
    }
  };

  const state = snapshot?.license?.state ?? 'missing';
  const isValid = state === 'valid';
  const isExpired = state === 'expired';
  const isInvalid = state === 'invalid' || isExpired;
  const expiresAt = snapshot?.license?.expiresAt ? new Date(snapshot.license.expiresAt) : null;
  const hasExpiry = Boolean(expiresAt && !Number.isNaN(expiresAt.getTime()));
  const formattedExpiry = hasExpiry && expiresAt
    ? new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(expiresAt)
    : t('settings.license.expiryUnknown');
  const remainingDays = hasExpiry && expiresAt
    ? Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000))
    : null;
  const usedToday = Math.max(0, snapshot?.quota?.started ?? 0);
  const dailyLimit = Math.max(0, snapshot?.limit ?? 20);
  const badgeLabel = isValid
    ? t(isChannelBuild ? 'sessions.sidebar.footer.license.channelEdition' : 'sessions.sidebar.footer.license.commercialEdition')
    : isExpired
      ? t('settings.license.badgeExpired')
      : isInvalid
        ? t('settings.license.badgeInvalid')
        : t('settings.license.badgeTrial');
  const badgeClassName = isValid
    ? 'border-[var(--primary-base)] bg-[color-mix(in_srgb,var(--primary-base)_10%,transparent)] text-[var(--primary-base)]'
    : isInvalid
      ? 'border-[var(--status-error-border)] bg-[var(--status-error-background)] text-[var(--status-error)]'
      : 'border-[var(--status-warning-border)] bg-[var(--status-warning-background)] text-[var(--status-warning)]';
  const isWorking = busy !== null;

  return (
    <SettingsPageLayout
      title={t('settings.license.title')}
      titleAccessory={(
        <span className={cn('inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-[12px] font-medium leading-[18px]', badgeClassName)}>
          {badgeLabel}
        </span>
      )}
      description={loadError || t('settings.license.description')}
    >
      {!isValid ? (
        <SettingsSection
          settingsItem="license.trial"
          title={isExpired ? t('settings.license.trialExpiredTitle') : t('settings.license.trialTitle')}
          description={t('settings.license.trialDescription')}
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span className="typography-ui-label tabular-nums text-foreground">
              {t('settings.license.remainingTodayLabel')}
            </span>
            <span className="typography-ui-label tabular-nums text-foreground">
              {t('settings.license.remainingTodayValue', { count: Math.max(0, dailyLimit - usedToday) })}
            </span>
            <span className="typography-meta tabular-nums text-muted-foreground">
              {t('settings.license.trialUsage', { used: usedToday, limit: dailyLimit })}
            </span>
          </div>
        </SettingsSection>
      ) : (
        <SettingsSection
          settingsItem="license.term"
          title={t('settings.license.currentTerm')}
          description={remainingDays !== null ? t('settings.license.daysRemaining', { count: remainingDays }) : undefined}
        >
          <p className="typography-ui-label tabular-nums text-foreground">
            {t('settings.license.validUntil', { date: formattedExpiry })}
          </p>
        </SettingsSection>
      )}

      {isExpired || isInvalid ? (
        <SettingsSection
          settingsItem="license.issue"
          title={isExpired ? t('settings.license.expiredTitle') : t('settings.license.invalidTitle')}
          description={isExpired ? t('settings.license.expiredDescription') : t('settings.license.invalidDescription')}
        >
          <p className="typography-meta text-muted-foreground">
            {snapshot?.license?.code ?? t('settings.license.statusInvalid')}
          </p>
        </SettingsSection>
      ) : null}

      <SettingsSection
        settingsItem="license.fingerprint"
        title={t('settings.license.deviceCode')}
        description={fingerprintGenerated ? t('settings.license.deviceCodeGenerated') : t('settings.license.deviceCodeDescription')}
        headerAction={(
          <Button variant="default" disabled={isWorking} onClick={() => void generateFingerprint()}>
            {busy === 'fingerprint' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
            {fingerprintGenerated ? t('settings.license.deviceCodeGeneratedAction') : t('settings.license.generateDeviceCode')}
          </Button>
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={isWorking} onClick={() => void refresh()}>
            {busy === 'refresh' ? <Icon name="loader-4" className="size-4 animate-spin" /> : t('settings.license.refresh')}
          </Button>
          <span className="typography-meta text-muted-foreground">{t('settings.license.deviceCodeDescription')}</span>
        </div>
      </SettingsSection>

      <SettingsSection
        settingsItem="license.import"
        title={t('settings.license.importTitle')}
        description={isExtending ? t('settings.license.extendDescription') : t('settings.license.description')}
        headerAction={isValid && !isExtending ? (
          <Button variant="outline" size="sm" onClick={() => setIsExtending(true)}>
            {t('settings.license.extend')}
          </Button>
        ) : undefined}
      >
        <input
          ref={fileInputRef}
          className="hidden"
          type="file"
          accept=".license,.lic,.txt"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void selectBrowserFile(file);
          }}
        />
        <button
          type="button"
          disabled={isWorking}
          onClick={() => void selectLicense()}
          onDragEnter={(event) => {
            event.preventDefault();
            if (!isWorking) setIsDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
          }}
          onDrop={(event) => void dropLicense(event)}
          className={cn(
            'group flex min-h-36 w-full flex-col items-center justify-center rounded-lg border-[1.5px] border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
            verificationError
              ? 'border-[var(--status-error-border)] bg-[var(--status-error-background)]'
              : selectedLicense
                ? 'border-[var(--status-success-border)] bg-[var(--status-success-background)]'
                : isDragging
                  ? 'border-[var(--primary-base)] bg-[color-mix(in_srgb,var(--primary-base)_8%,transparent)]'
                  : 'border-[var(--interactive-border)] bg-[var(--surface-elevated)] hover:border-[var(--primary-base)]',
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-lg bg-[var(--surface-background)] text-[var(--primary-base)]">
            <Icon name="upload-2" className="size-6" />
          </span>
          <span className="typography-ui-label mt-3 font-normal text-foreground">
            {selectedLicense ? selectedLicense.name : t('settings.license.chooseFile')}
          </span>
          <span className={cn('typography-meta mt-1', verificationError ? 'text-[var(--status-error)]' : 'text-muted-foreground')}>
            {selectedLicense
              ? t('settings.license.fileReady')
              : verificationError || t('settings.license.fileHint')}
          </span>
        </button>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="default"
            disabled={!selectedLicense || isWorking}
            onClick={() => void importLicense()}
          >
            {busy === 'import' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
            {isExtending ? t('settings.license.verifyExtend') : verificationError ? t('settings.license.retryVerify') : t('settings.license.verify')}
          </Button>
          <Button variant="ghost" disabled={isWorking} onClick={() => { resetImport(); setIsExtending(false); }}>
            {t('settings.license.cancel')}
          </Button>
          <Button variant="ghost" disabled={isWorking} onClick={() => void refresh()}>
            {busy === 'refresh' ? <Icon name="loader-4" className="size-4 animate-spin" /> : t('settings.license.refresh')}
          </Button>
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};
