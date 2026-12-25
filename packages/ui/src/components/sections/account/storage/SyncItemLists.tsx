import React from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { SyncSnapshot } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

type NamespaceSnapshot = SyncSnapshot['namespaces'][string];
type T = ReturnType<typeof useI18n>['t'];

const deferredReason = (t: T, reason: string): string | null => {
  const text = reason.toLowerCase();
  if (text === 'lazy') return null;
  if (text.includes('machine-bound')) return t('settings.account.storage.items.deferred.machineBound');
  if (text.includes('secret') || text.includes('credential')) return t('settings.account.storage.items.deferred.secrets');
  if (text.includes('project') || text.includes('personal storage') || text.includes('store holding')) return t('settings.account.storage.items.deferred.project');
  return t('settings.account.storage.items.deferred.other');
};

const skippedReason = (t: T, reason: string): string => {
  if (reason === 'too-large') return t('settings.account.storage.items.skipped.tooLarge');
  if (reason === 'quota') return t('settings.account.storage.items.skipped.quota');
  return t('settings.account.storage.items.skipped.machineBound');
};

const shortTitle = (title: string | undefined, key: string) => title || key;

export const SyncItemLists: React.FC<{ deferred: NamespaceSnapshot['deferred']; skipped: NamespaceSnapshot['skipped'] }> = ({ deferred, skipped }) => {
  const { t } = useI18n();
  const waiting = deferred.flatMap((item) => {
    const reason = deferredReason(t, item.reason);
    return reason ? [{ key: item.key, title: shortTitle(item.title, item.key), reason }] : [];
  });
  const left = skipped.map((item) => ({ key: item.key, title: shortTitle(item.title, item.key), reason: skippedReason(t, item.reason) }));
  if (waiting.length === 0 && left.length === 0) return null;
  const summary = [
    waiting.length > 0 ? t('settings.account.storage.items.waiting', { count: waiting.length }) : null,
    left.length > 0 ? t('settings.account.storage.items.skipped', { count: left.length }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <Collapsible>
      <CollapsibleTrigger className="oc-control-focus focus-visible:ring-0 w-fit gap-1 px-0 py-0 typography-meta text-muted-foreground hover:bg-transparent hover:text-foreground">
        {summary}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="mt-1 space-y-0.5">
          {[...waiting, ...left].map((item) => (
            <li key={item.key} className="typography-meta [overflow-wrap:anywhere]">
              <span className="text-foreground" title={item.key}>{item.title}</span>
              <span className="text-muted-foreground"> · {item.reason}</span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
};
