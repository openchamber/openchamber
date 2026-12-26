import type { JSX } from "nsh";

export type HostSwitcherProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embedded?: boolean;
  onHostSwitched?: () => void;
  testID?: string;
};

export type HostSwitcherComponent = (props: HostSwitcherProps) => JSX.Element;
