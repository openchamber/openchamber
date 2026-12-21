export const doneHintSwitchState = ({ saved, workEnabled, jevAvailable }: { saved: boolean; workEnabled: boolean; jevAvailable: boolean }) => ({
  checked: saved,
  disabled: !saved && (!workEnabled || !jevAvailable),
  showAccessNote: !jevAvailable,
});
