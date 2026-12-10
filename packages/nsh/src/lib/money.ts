import { currentIntlLocale } from "./i18n";
import { NumberFormat } from "./i18n/intl";

export const formatMoney = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return new NumberFormat(currentIntlLocale(), {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(0);
  }
  return new NumberFormat(currentIntlLocale(), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: value < 0.01 ? 4 : 2,
    maximumFractionDigits: value < 0.01 ? 4 : 2,
  }).format(value);
};
