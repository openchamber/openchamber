import type { I18nKey, I18nParams } from '@/lib/i18n';
import type { LeadReturn } from '@/lib/leadReturn';

type Translate = (key: I18nKey, params?: I18nParams) => string;

const awayLabel = (minutes: number, t: Translate): string => {
    if (minutes < 60) return t('common.relative.minutesAgoCompact', { count: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 48) return t('common.relative.hoursAgoCompact', { count: hours });
    return t('common.relative.daysAgoCompact', { count: Math.round(hours / 24) });
};

export const leadReturnLabel = ({ awayMinutes, turns, atLeast }: LeadReturn, t: Translate): string => t(
    atLeast ? 'chat.message.context.leadReturnAtLeast' : 'chat.message.context.leadReturn',
    { duration: awayLabel(awayMinutes, t), count: turns },
);
