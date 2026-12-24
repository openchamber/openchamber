import { DateTimeFormat, DisplayNames, ListFormat, NumberFormat, PluralRules, RelativeTimeFormat } from "../lib/i18n/intl";

const callable = <C extends new (...args: never[]) => object>(Constructor: C) =>
  new Proxy(Constructor, { apply: (target, _receiver, args: ConstructorParameters<C>) => new target(...args) });

for (const [name, value] of Object.entries({ DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat, PluralRules, DisplayNames })) {
  Object.defineProperty(Intl, name, { value: callable(value), writable: true, configurable: true, enumerable: false });
}
