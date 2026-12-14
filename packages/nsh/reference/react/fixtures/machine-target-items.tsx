import { useLayoutEffect, useState } from "react";

import { WorktreeCreateActions } from "@/components/chat/composer/ui/MachineTargetItems";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { machineTargetItemsLocale, machineTargetItemsStates } from "../../../src/ui/machine-target-items.states";

const ACTION_CLASS = "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label hover:bg-[var(--interactive-hover)] focus-visible:bg-[var(--interactive-hover)] focus-visible:outline-none";
const ignore = () => undefined;

export function WorktreeCreateActionsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: machineTargetItemsLocale, dictionary: dict });
    setReady(true);
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);
  if (!ready) return null;

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, color: "var(--surface-elevated-foreground)" }}>
        {machineTargetItemsStates.map(({ id, width, direction, custom, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} ref={(node) => {
              node?.children[0]?.setAttribute("data-testid", `${id}-quick`);
              node?.children[1]?.setAttribute("data-testid", `${id}-custom`);
            }}>
              <WorktreeCreateActions
                {...props}
                className={ACTION_CLASS}
                onQuick={ignore}
                onCustom={custom ? ignore : undefined}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
