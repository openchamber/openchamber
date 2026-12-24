import type { RepositoryChangeRequestReference } from '@/lib/api/types';
import type { I18nParams, I18nKey } from '@/lib/i18n';
import type { MergeBypass, MergeBypassHold } from '@/lib/source-control/types';

type LiveMerge = {
    state: string;
    draft: boolean;
    headSha?: string;
    mergeable: boolean | null;
    mergeableState: string | null;
    isInMergeQueue?: boolean;
};

const NAMED_CHECKS = 5;

const HOLD_KEYS = {
    review: 'sourceBoard.merge.bypass.review',
    changes_requested: 'sourceBoard.merge.bypass.changesRequested',
    conversations: 'sourceBoard.merge.bypass.conversations',
    behind: 'sourceBoard.merge.bypass.behind',
    queue: 'sourceBoard.merge.bypass.queue',
    unknown: 'sourceBoard.merge.bypass.unknown',
} as const satisfies Record<Exclude<MergeBypassHold['kind'], 'checks'>, I18nKey>;

export const offeredMergeBypass = (
    pull: Pick<RepositoryChangeRequestReference, 'state' | 'draft' | 'headSha'> | null,
    bypass: MergeBypass | null | undefined,
    live: LiveMerge | null,
): MergeBypass | null => {
    if (!pull || pull.state !== 'open' || pull.draft || !bypass || bypass.headSha !== pull.headSha) return null;
    if (!live) return bypass;
    if (live.state !== 'open' || live.draft || live.isInMergeQueue || live.mergeable === false || live.mergeableState === 'dirty') return null;
    if (live.headSha !== undefined && live.headSha !== pull.headSha) return null;
    const mergesNormally = live.mergeableState === 'clean' || live.mergeableState === 'unstable' || live.mergeableState === 'has_hooks';
    return mergesNormally && !bypass.holds.some((hold) => hold.kind === 'queue') ? null : bypass;
};

export const mergeBypassMessage = (
    t: (key: I18nKey, params?: I18nParams) => string,
    { title, base, holds }: { title: string; base: string; holds: MergeBypassHold[] },
): string => [
    t('sourceBoard.merge.bypass.despite', { title, base }),
    ...holds.map((hold) => {
        if (hold.kind !== 'checks') return `• ${t(HOLD_KEYS[hold.kind], { base })}`;
        const names = hold.names.slice(0, NAMED_CHECKS).join(', ');
        const count = hold.names.length - NAMED_CHECKS;
        return `• ${count > 0 ? t('sourceBoard.merge.bypass.checksMore', { names, count }) : t('sourceBoard.merge.bypass.checks', { names })}`;
    }),
].join('\n');
