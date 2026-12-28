import { cleanup, platform, signal, Text, View } from "nsh";

import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import { updateDesktopSettings } from "@/lib/persistence";
import type { ReferencePreviewDisplaySettings } from "@/stores/useReferencePreviewDisplayStore";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuCheckboxItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

type DisplayChanges = Partial<ReferencePreviewDisplaySettings>;

export type PreviewDisplayMenuProps = DisplayChanges & {
  onDisplayChange?: (changes: DisplayChanges) => void;
  defaultOpen?: boolean;
  testID?: string;
};

const LABEL = "references.picker.preview.display.label";
const OPTIONS = [
  { id: "newest-first", field: "referencePreviewNewestFirst", key: "references.picker.preview.display.newestFirst", icon: "arrow-up-down" },
  { id: "collapse-description", field: "referencePreviewCollapseDescription", key: "references.picker.preview.display.collapseDescription", icon: "contract-up-down" },
] as const;
const TRIGGER_CLASS = `size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[7px] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${REFERENCE_META_TEXT}`;
const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";

export function PreviewDisplayMenu(props: PreviewDisplayMenuProps) {
  const display = signal<DisplayChanges>({});
  const menuOpen = signal(props.defaultOpen ?? false);
  const touchTooltip = signal(false);
  let closeTimer: number | undefined;
  cleanup(() => {
    if (closeTimer !== undefined) clearTimeout(closeTimer);
  });

  const showTouchTooltip = () => {
    if (menuOpen()) return;
    if (closeTimer !== undefined) clearTimeout(closeTimer);
    touchTooltip.set(true);
    closeTimer = setTimeout(() => touchTooltip.set(false), 1600);
  };
  const change = (field: keyof ReferencePreviewDisplaySettings, checked: boolean) => {
    const changes = { [field]: checked };
    if (props[field] === undefined) display.set({ ...display(), ...changes });
    if (props.onDisplayChange) props.onDisplayChange(changes);
    else void updateDesktopSettings(changes);
  };

  return (
    <DropdownMenu
      align="end"
      contentClass="min-w-[200px]"
      open={menuOpen()}
      onOpenChange={(open) => {
        menuOpen.set(open);
        if (open) touchTooltip.set(false);
      }}
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={t(LABEL)}
          class={TRIGGER_CLASS}
          delayLongPress={TOUCH ? 600 : undefined}
          onLongPress={TOUCH ? showTouchTooltip : undefined}
          tooltip={
            <TooltipContent
              testID={props.testID ? `${props.testID}-tooltip` : undefined}
              side="bottom"
              sideOffset={6}
              disabled={menuOpen()}
              open={touchTooltip() ? true : undefined}
            >
              <Text>{t(LABEL)}</Text>
            </TooltipContent>
          }
        >
          <Icon name="more-2" class="size-3.5" />
        </View>
      }
    >
      {OPTIONS.map(({ id, field, key, icon }) => (
        <View class="relative">
          <DropdownMenuCheckboxItem
            testID={props.testID ? `${props.testID}-${id}` : undefined}
            label={t(key)}
            class="items-center ps-[1.875rem]"
            checked={props[field] ?? display()[field] ?? false}
            closeOnSelect={false}
            onCheckedChange={(checked) => change(field, checked)}
          />
          <View class="pointer-events-none absolute inset-y-0 start-2 justify-center" accessibilityElementsHidden>
            <Icon name={icon} class="size-3.5 text-surface-elevated-foreground" />
          </View>
        </View>
      ))}
    </DropdownMenu>
  );
}
