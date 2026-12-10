import { currentIntlLocale } from "./i18n";
import { NumberFormat } from "./i18n/intl";

export const formatCompactNumber = (value: number): string => new NumberFormat(currentIntlLocale(), {
  notation: "compact",
  compactDisplay: "short",
  maximumFractionDigits: 1,
  minimumFractionDigits: 0,
}).format(value);
