import type { I18nKey as UiI18nKey } from "@/lib/i18n/store";
import type { I18nParams } from "@/lib/i18n/format";

import { translate } from "./index";

export const translateUi = (key: UiI18nKey, params?: I18nParams): string => translate(key, params);
