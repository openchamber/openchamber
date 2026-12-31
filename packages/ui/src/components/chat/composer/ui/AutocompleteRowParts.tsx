import React from 'react';

import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type AutocompleteScope = 'user' | 'project' | 'opencode' | 'openchamber';

const SCOPE_TONE = {
  project: 'bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)] text-[color-mix(in_srgb,var(--status-info)_70%,var(--foreground))]',
  user: 'bg-[color-mix(in_srgb,var(--status-success)_10%,transparent)] text-[color-mix(in_srgb,var(--status-success)_70%,var(--foreground))]',
  other: 'bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] text-muted-foreground',
} as const;

const SCOPE_LABEL = {
  user: 'chat.autocomplete.scope.user',
  project: 'chat.autocomplete.scope.project',
  opencode: 'chat.autocomplete.scope.opencode',
  openchamber: 'chat.autocomplete.scope.openchamber',
} as const;

export function AutocompleteLoadingRow() {
  const { t } = useI18n();
  return (
    <div className="flex items-center px-2 py-1.5 typography-ui-label text-muted-foreground">
      <span className="flex h-[1lh] items-center">
        <Spinner className="size-3.5" aria-label={t('common.loading')} />
      </span>
    </div>
  );
}

export function AutocompleteRowDetail({ scope, extension, description }: {
  scope?: AutocompleteScope | null;
  extension?: string;
  description?: string | null;
}) {
  const { t } = useI18n();
  const text = description?.replace(/\s+/g, ' ').trim();
  const label = extension ?? (scope ? t(SCOPE_LABEL[scope]) : null);
  return (
    <>
      <span className="min-w-0 flex-1 truncate font-normal text-muted-foreground">{text}</span>
      {label ? (
        <span
          className={cn(
            'max-w-32 shrink-0 truncate rounded-[calc(5px*var(--oc-corners,1))] px-1.5 py-0.5 typography-micro leading-tight',
            scope === 'project' ? SCOPE_TONE.project : scope === 'user' ? SCOPE_TONE.user : SCOPE_TONE.other,
          )}
        >
          {label}
        </span>
      ) : null}
    </>
  );
}
