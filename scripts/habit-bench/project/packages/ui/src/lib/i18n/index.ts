import { de } from './messages/de';
import { en } from './messages/en';
import { es } from './messages/es';
import { uk } from './messages/uk';

const dictionaries = { en, uk, de, es };
export type Locale = keyof typeof dictionaries;
export type MessageKey = keyof typeof en;

export const translate = (locale: Locale, key: MessageKey): string => dictionaries[locale][key] ?? en[key];
