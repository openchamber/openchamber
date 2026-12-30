import { getCurrentIntlLocale } from './i18n';


export const formatMoney = (value: number): string => {
  const amount = Number.isFinite(value) && value > 0 ? value : 0;
  const digits = amount > 0 && amount < 0.01 ? 4 : 2;
  return new Intl.NumberFormat(getCurrentIntlLocale(), {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
};
