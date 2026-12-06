import { shortcutRegistry } from '@/lib/shortcuts';

interface ActiveSelectionToolbarRegistration {
  dismiss: () => void;
  resumeGlobalShortcuts: () => void;
}

const activeSelectionToolbarRegistrations: ActiveSelectionToolbarRegistration[] = [];

const releaseSelectionToolbar = (registration: ActiveSelectionToolbarRegistration): void => {
  const index = activeSelectionToolbarRegistrations.indexOf(registration);
  if (index === -1) return;

  activeSelectionToolbarRegistrations.splice(index, 1);
  registration.resumeGlobalShortcuts();
};

export const registerActiveSelectionToolbar = (dismiss: () => void): (() => void) => {
  const registration: ActiveSelectionToolbarRegistration = {
    dismiss,
    resumeGlobalShortcuts: shortcutRegistry.suspend(),
  };
  activeSelectionToolbarRegistrations.push(registration);

  return () => releaseSelectionToolbar(registration);
};

export const hasActiveSelectionToolbar = (): boolean => activeSelectionToolbarRegistrations.length > 0;

export const dismissActiveSelectionToolbar = (): boolean => {
  const registration = activeSelectionToolbarRegistrations.at(-1);
  if (!registration) return false;

  releaseSelectionToolbar(registration);
  registration.dismiss();
  return true;
};
