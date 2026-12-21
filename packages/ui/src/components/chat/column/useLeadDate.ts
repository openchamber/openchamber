import { getIntlLocale, useI18n } from '@/lib/i18n';
import { formatTimeForPreference } from '@/lib/timeFormat';
import { useUIStore } from '@/stores/useUIStore';

export function useLeadDate(precision: 'minute' | 'second' = 'minute') {
  const { locale } = useI18n();
  const preference = useUIStore((state) => state.timeFormatPreference);
  const dateLocale = locale === 'en' ? 'en-GB' : getIntlLocale(locale);
  return (at: number) => {
    const date = new Date(at);
    if (!Number.isFinite(date.getTime())) return '';
    const day = date.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' });
    return `${day}, ${formatTimeForPreference(date, preference, { precision })}`;
  };
}
