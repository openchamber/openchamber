import type { Locale } from "../lib/i18n";

type RepositoryConfigurationDialogState = {
  id: string;
  width: number;
  height: number;
  locale: Locale;
  props: {
    open: boolean;
    directory: string;
    bottomSheet?: boolean;
  };
};

const directory = "/workspace/example";
const wide = { width: 1280, height: 800, locale: "en" } as const;
const open = { open: true, directory };
const unit = "source-control-binding-settings";

export const sourceControlBindingSettingsStates: readonly [RepositoryConfigurationDialogState, ...RepositoryConfigurationDialogState[]] = [
  { id: `${unit}-open`, ...wide, props: open },
  { id: `${unit}-closed`, ...wide, props: { open: false, directory } },
  { id: `${unit}-narrow`, width: 390, height: 480, locale: "de", props: open },
  { id: `${unit}-rtl`, ...wide, locale: "ar", props: open },
  { id: `${unit}-sheet`, width: 390, height: 700, locale: "en", props: { ...open, bottomSheet: true } },
];

export function repositoryConfigurationState(id?: string) {
  return sourceControlBindingSettingsStates.find((state) => state.id === id) ?? sourceControlBindingSettingsStates[0];
}
