import type { useI18n } from '@/lib/i18n';
import type { HookNotice } from '@/lib/opencode/session-notices';

type Translate = ReturnType<typeof useI18n>['t'];
type Outcome = HookNotice['outcomes'][number];

function blockText(event: HookNotice['event'], t: Translate) {
    const enforced = event === 'UserPromptSubmit' || event === 'PreToolUse' || event === 'PermissionRequest';
    return t(enforced ? 'chat.sessionNotice.hook.blocked' : 'chat.sessionNotice.hook.failed');
}

function outcomeText(row: Outcome, event: HookNotice['event'], t: Translate) {
    if (row.timedOut) return t('chat.sessionNotice.hook.timeout');
    if (row.status === 'blocked') return blockText(event, t);
    if (row.failure) return t(`chat.sessionNotice.hook.${row.failure}`);
    if (row.warning) return t('chat.sessionNotice.hook.warning');
    if (row.status === 'error') return t('chat.sessionNotice.hook.failed');
    const result = row.notice;
    if (!result) return t('chat.sessionNotice.hook.completed');
    if (result.code !== 'usage') return t(`chat.sessionNotice.hook.${result.code}`);
    if (result.memory === 'retained' && result.topic) {
        return t('chat.sessionNotice.hook.savedTopic', { topic: result.topic });
    }
    return t(`chat.sessionNotice.hook.memory.${result.memory}`);
}

function hookHeadline(card: HookNotice, t: Translate): string {
    if (card.failure) return t(`chat.sessionNotice.hook.${card.failure}`);
    if (card.status === 'error' && !card.warning) {
        const error = card.outcomes.find((item) => item.status === 'error' && !item.warning);
        return error ? outcomeText(error, card.event, t) : t('chat.sessionNotice.hook.failed');
    }
    if (card.effect === 'deny') return t('chat.sessionNotice.hook.deny');
    if (card.status === 'blocked') return blockText(card.event, t);
    if (card.warning) return t('chat.sessionNotice.hook.warning');
    if (card.effect) return t(`chat.sessionNotice.hook.${card.effect}`);
    const usage = card.outcomes.map(row => row.notice).filter(result => result?.code === 'usage');
    if (usage.some(result => result.memory === 'failed')) return t('chat.sessionNotice.hook.memory.failed');
    if (usage.some(result => result.recall === 'failed')) return t('chat.sessionNotice.hook.recall.failed');
    if (usage.some(result => result.memory === 'missing')) return t('chat.sessionNotice.hook.memory.missing');
    if (usage.some(result => result.recall === 'missing')) return t('chat.sessionNotice.hook.recall.missing');
    if (usage.some(result => result.docs === 'missing')) return t('chat.sessionNotice.hook.docs.missing');
    const principal = card.outcomes.find((item) => item.notice?.code === 'question_pending')
        ?? card.outcomes.find((item) => item.notice?.code === 'usage')
        ?? card.outcomes.find((item) => item.notice?.code === 'checking' || item.notice?.code === 'unverified')
        ?? card.outcomes.find((item) => item.notice && item.notice.code !== 'skipped')
        ?? card.outcomes[0];
    return principal ? outcomeText(principal, card.event, t) : t('chat.sessionNotice.hook.completed');
}

export function presentHookNotice(card: HookNotice, t: Translate) {
    const title = hookHeadline(card, t);
    const phase = card.event === 'unknown' ? t('settings.page.hooks.title') : t(`chat.sessionNotice.hook.event.${card.event}`);
    const rows = card.outcomes.map((row) => {
        const result = row.notice;
        const detail = result?.code === 'usage'
            ? [t(`chat.sessionNotice.hook.recall.${result.recall}`), t(`chat.sessionNotice.hook.docs.${result.docs}`)].join(' · ')
            : undefined;
        const scope = row.scope ? t(row.scope === 'project' ? 'settings.hooks.scope.project' : 'settings.hooks.scope.user') : '';
        const exit = row.exitCode === undefined ? '' : t('markdownRenderer.code.run.failed', { code: row.exitCode });
        return {
            name: row.hookName || row.hookId,
            result: outcomeText(row, card.event, t),
            detail,
            technical: [row.hookId, scope, exit].filter(Boolean).join(' · '),
        };
    });
    const fallback = !rows.length && card.count ? t('chat.sessionNotice.hook.runCount', { count: card.count }) : undefined;
    const summary = card.unsupported
        ? [t('chat.sessionNotice.hook.stopUnsupported'), fallback].filter(Boolean).join(' ')
        : card.effect ? t(`chat.sessionNotice.hook.${card.effect}`) : fallback;
    return {
        title,
        text: phase,
        hook: {
            expandLabel: t('chat.sessionNotice.hook.show', { title }),
            collapseLabel: t('chat.sessionNotice.hook.hide', { title }),
            event: card.event === 'unknown' ? phase : card.event,
            technical: t('chat.sharedPage.draft.technical'),
            rows,
            summary: summary ?? (rows.some((row) => row.result === title) ? undefined : title),
        },
    };
}

export type HookNoticeDetails = ReturnType<typeof presentHookNotice>['hook'];
