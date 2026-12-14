import type { I18nKey } from "../lib/i18n";

export type SshConfirmationState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  instanceId: string | null;
  initiallyOpen: boolean;
  messageKey: I18nKey;
  actionKey?: I18nKey;
  nested?: boolean;
  sheet?: boolean;
};

const base = {
  id: "use-ssh-confirmation",
  width: 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  instanceId: "first",
  initiallyOpen: true,
  messageKey: "settings.remoteInstances.page.confirm.storeSshPasswordPlaintext",
} as const satisfies SshConfirmationState;

export const sshConfirmationStates: readonly SshConfirmationState[] = [
  base,
  { ...base, id: "use-ssh-confirmation-closed", initiallyOpen: false },
  { ...base, id: "use-ssh-confirmation-no-instance", instanceId: null, initiallyOpen: false },
  { ...base, id: "use-ssh-confirmation-ui-password", messageKey: "settings.remoteInstances.page.confirm.storeUiPasswordPlaintext" },
  {
    ...base,
    id: "use-ssh-confirmation-narrow",
    width: 320,
    height: 360,
    messageKey: "settings.remoteInstances.sidebar.confirm.localPortInUseRetry",
    actionKey: "settings.remoteInstances.sidebar.actions.retry",
  },
  {
    ...base,
    id: "use-ssh-confirmation-rtl",
    direction: "rtl",
    locale: "ar",
    messageKey: "settings.remoteInstances.page.confirm.bindAllInterfaces",
  },
  { ...base, id: "use-ssh-confirmation-sheet", width: 390, height: 844, sheet: true },
  { ...base, id: "use-ssh-confirmation-nested", nested: true, initiallyOpen: false },
];
