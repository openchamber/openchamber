import { DateTimeFormat, dateToLocaleDateString, dateToLocaleString, dateToLocaleTimeString } from "./date-time-format";
import { DisplayNames } from "./display-names";
import { ListFormat } from "./list-format";
import { NumberFormat, formatNumberToLocaleString } from "./number-format";
import { PluralRules } from "./plural-rules";
import { RelativeTimeFormat } from "./relative-time-format";

export const Intl = { DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat, PluralRules, DisplayNames } as const;

export { DateTimeFormat, DisplayNames, ListFormat, NumberFormat, PluralRules, RelativeTimeFormat };
export { dateToLocaleDateString, dateToLocaleString, dateToLocaleTimeString, formatNumberToLocaleString };
export { setDefaultIntlTag } from "./locale-data";
export type { DateTimeFormatOptions } from "./date-time-format";
export type { NumberFormatOptions } from "./number-format";
export type { RelativeTimeFormatOptions, RelativeTimeUnit } from "./relative-time-format";
export type { ListFormatOptions } from "./list-format";
