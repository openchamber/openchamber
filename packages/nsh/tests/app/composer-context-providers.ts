import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeThemes } from "../../src/state/theme-bridge";

export function installComposerContextProviders() {
  bridgeI18n();
  bridgeThemes();
}
