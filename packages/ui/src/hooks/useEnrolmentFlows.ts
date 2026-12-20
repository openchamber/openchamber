import type { AccountLink } from '@openchamber/account-core';
import { parseAccountLink } from '@openchamber/account-core';
import React from 'react';

import { isQrScanSupported, scanQrText } from '@/apps/mobileQrScan';
import type { EnrolmentRequestActions, EnrolmentRequestData } from '@/components/sections/account/storage/EnrolmentRequest';
import { toast } from '@/components/ui';
import type { AccountStorageView } from '@/hooks/useAccountStorage';
import { StorageRequestError, type AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

export const failureText = (t: T, error: StorageRequestError | null): string => {
  if (!error) return t('settings.account.storage.toast.unreachable');
  switch (error.code) {
    case 'unreachable': return t('settings.account.storage.toast.unreachable');
    case 'bad-kit': return t('settings.account.storage.toast.badKit');
    case 'wrong-kit': return t('settings.account.storage.toast.wrongKit');
    case 'old-kit': return t('settings.account.storage.toast.oldKit');
    case 'wrong-check': return t('settings.account.storage.kit.wrongCheck');
    case 'no-draft': return t('settings.account.storage.kit.expired');
    default: return t('settings.account.storage.toast.failed', { message: error.message || error.code });
  }
};

export const useEnrolmentFlows = (storage: AccountStorageView, keys: AccountKeys | null) => {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState(false);

  const run = async <Result,>(task: () => Promise<Result>, onError?: (error: StorageRequestError | null) => void): Promise<Result | null> => {
    setBusy(true);
    try {
      return await task();
    } catch (error) {
      const failure = error instanceof StorageRequestError ? error : null;
      if (onError) onError(failure);
      else toast.error(failureText(t, failure));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const approveWithCode = async (accountId: string, request: EnrolmentRequestData, code: string): Promise<string | null> => {
    const target = storage.backend;
    if (!target) return null;
    const name = request.deviceName ?? t('settings.account.storage.requests.unnamed');
    let problemMessage: string | null = null;
    await run(async () => {
      const answer = await target.approve(accountId, request.id, code);
      if (answer.approved) toast.success(t('settings.account.storage.requests.approved', { device: name }));
      else problemMessage = answer.attemptsLeft === false ? t('settings.account.storage.requests.lastTry') : t('settings.account.storage.requests.wrongCode');
      await storage.reload();
    }, (error) => { problemMessage = failureText(t, error); });
    return problemMessage;
  };

  const canScan = storage.backend?.kind === 'phone' && isQrScanSupported();

  const scanLink = async (): Promise<AccountLink | null> => {
    const scanned = await scanQrText();
    if (scanned.status === 'cancelled') return null;
    const link = scanned.status === 'ok' ? parseAccountLink(scanned.text) : null;
    if (!link) toast.error(t('settings.account.storage.scan.invalid'));
    return link;
  };

  const scanToJoin = async (accountId: string) => {
    const link = await scanLink();
    if (!link) return;
    if (link.type !== 'join-account') {
      toast.error(t('settings.account.storage.scan.invalid'));
      return;
    }
    await followLink(accountId, link);
  };

  const followLink = async (accountId: string, link: AccountLink) => {
    const target = storage.backend;
    if (!target) return;
    if (link.accountId !== accountId) {
      toast.error(t('settings.account.storage.scan.otherAccount'));
      return;
    }
    if (link.type === 'join-account') {
      await run(async () => { await target.startEnrolment(accountId, link.code); await storage.reload(); });
      return;
    }
    const request = keys?.pendingEnrolments.find((entry) => entry.id === link.enrolmentId);
    if (!request) {
      toast.error(t('settings.account.storage.scan.noRequest'));
      return;
    }
    const problemMessage = await approveWithCode(accountId, request, link.code);
    if (problemMessage) toast.error(problemMessage);
  };

  const requestActions: EnrolmentRequestActions = {
    onApprove: (request, code) => (keys ? approveWithCode(keys.accountId, request, code) : Promise.resolve(null)),
    onDeny: (request) => {
      const target = storage.backend;
      if (keys && target) void run(async () => storage.apply((await target.deny(keys.accountId, request.id)).accounts));
    },
    onStartMatch: (request) => {
      const target = storage.backend;
      if (keys && target) void run(async () => storage.apply((await target.startMatch(keys.accountId, request.id)).accounts));
    },
    onConfirmMatch: (request, code) => {
      const target = storage.backend;
      if (!keys || !target) return;
      const name = request.deviceName ?? t('settings.account.storage.requests.unnamed');
      void run(async () => {
        const answer = await target.confirmMatch(keys.accountId, request.id, code);
        const finish = { description: t('settings.account.storage.requests.finishThereHint', { device: name }), duration: Infinity };
        if (answer.approved) toast.info(t('settings.account.storage.requests.finishThere', { device: name }), finish);
        else toast.error(t('settings.account.storage.requests.matchWrong'));
        await storage.reload();
      });
    },
    onScan: canScan ? (request) => {
      void scanLink().then((link) => {
        if (!link || !keys) return;
        if (link.type !== 'add-device' || link.enrolmentId !== request.id) {
          toast.error(t('settings.account.storage.scan.otherRequest'));
          return;
        }
        void followLink(keys.accountId, link);
      });
    } : null,
  };

  return { busy, run, canScan, scanToJoin, followLink, requestActions };
};
