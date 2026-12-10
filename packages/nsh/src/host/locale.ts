import { DateTimeFormat, ListFormat, NumberFormat, PluralRules, RelativeTimeFormat } from "../lib/i18n/intl";

for (const [name, value] of Object.entries({ DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat, PluralRules })) {
  Object.defineProperty(Intl, name, { value, writable: true, configurable: true, enumerable: false });
}
