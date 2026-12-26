import { getCurrentIntlLocale } from '@/lib/i18n';

const compactFormats = new Map<string, Intl.NumberFormat>();

const compactFormat = (locale: string): Intl.NumberFormat => {
  const known = compactFormats.get(locale);
  if (known) return known;
  const format = new Intl.NumberFormat(locale, {
    notation: 'compact',
    compactDisplay: 'short',
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  });
  compactFormats.set(locale, format);
  return format;
};

export const formatCompactNumber = (value: number): string => compactFormat(getCurrentIntlLocale()).format(value);
