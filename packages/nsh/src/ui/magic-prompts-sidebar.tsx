import { signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { defaultMagicPromptId, magicPromptGroups } from "./magic-prompts-sidebar-items";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsProjectSelector } from "./settings-project-selector";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";

export type MagicPromptsSidebarProps = {
  onItemSelect?: () => void;
  selectedPromptId?: string;
  setSelectedPromptId?: (id: string) => void;
  projectSelectorProps?: Omit<Parameters<typeof SettingsProjectSelector>[0], "className">;
  testID?: string;
};

export function MagicPromptsSidebar(props: MagicPromptsSidebarProps) {
  const localSelection = signal(defaultMagicPromptId);
  const selectedPromptId = () => props.selectedPromptId ?? localSelection();
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const select = (id: string) => {
    if (props.selectedPromptId === undefined) localSelection.set(id);
    props.setSelectedPromptId?.(id);
    props.onItemSelect?.();
  };

  return (
    <View testID={props.testID} class="h-full flex-col bg-background antialiased">
      <View testID={part("header")} class="shrink-0 border-b border-border px-3 pt-4 pb-3">
        <Text
          testID={part("title")}
          role="header"
          accessibilityLevel={2}
          class={`${SETTINGS_SECTION_TITLE_CLASS} text-start`}
        >
          {t("settings.magicPrompts.sidebar.title")}
        </Text>
        <Text testID={part("description")} class="mt-1 text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {t("settings.magicPrompts.sidebar.description")}
        </Text>
        <SettingsProjectSelector {...props.projectSelectorProps} className="mt-3" />
      </View>
      <ScrollableOverlay
        outerClass="min-h-0 flex-1"
        testID={part("list")}
        contentClass="gap-3 px-3 py-2"
        disableHorizontal
      >
        {magicPromptGroups.map((group) => (
          <View class="gap-1">
            <Text testID={part(`group-${group.id}`)} class="px-1 text-start text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t(group.label)}
            </Text>
            {group.items.map((item) => (
              <View
                testID={part(item.id)}
                role="button"
                accessibilityLabel={t(item.label)}
                onPress={() => select(item.id)}
                class={`w-full max-[1025px]:pointer-coarse:min-h-9 flex-row items-center rounded-md px-2 py-1.5 text-start text-foreground transition-colors ${FOCUS_FILL} ${
                  selectedPromptId() === item.id ? "bg-interactive-selection" : "hover:bg-interactive-hover"
                }`}
              >
                <Text class="min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal">{t(item.label)}</Text>
              </View>
            ))}
          </View>
        ))}
      </ScrollableOverlay>
    </View>
  );
}
