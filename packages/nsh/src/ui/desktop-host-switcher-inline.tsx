import { isDesktopShell } from "@/lib/desktop";
import { signal, Text, untracked } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DesktopHostSwitcherDialog } from "./desktop-host-switcher";
import type { HostSwitcherComponent } from "./host-switcher-props";
import { Icon } from "./icon";

export type DesktopHostSwitcherInlineProps = {
  isDesktopShell?: boolean;
  HostSwitcher?: HostSwitcherComponent;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
};

export function DesktopHostSwitcherInline(props: DesktopHostSwitcherInlineProps) {
  const ownOpen = signal(false);
  const setOpen = (open: boolean) => {
    if (props.open === undefined) ownOpen.set(open);
    props.onOpenChange?.(open);
  };
  const Switcher = untracked(() => props.HostSwitcher) ?? DesktopHostSwitcherDialog;
  const label = () => t("desktopHostSwitcher.actions.switchInstance");

  return () => props.isDesktopShell ?? isDesktopShell() ? (
    <>
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        class="w-full justify-center px-2 focus-visible:bg-interactive-hover transition-colors duration-150 ease-out"
        accessibilityLabel={label()}
        onPress={() => setOpen(true)}
      >
        <Icon name="server" class="h-4 w-4" />
        <Text>{label()}</Text>
      </Button>
      <Switcher
        open={props.open ?? ownOpen()}
        onOpenChange={setOpen}
        testID={props.testID && `${props.testID}-dialog`}
      />
    </>
  ) : null;
}
