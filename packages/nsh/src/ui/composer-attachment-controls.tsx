import { computed, Text, View } from "nsh";

import type { GuestAttachItem } from "@/hooks/useGuestSurfaces";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ProviderIcon } from "./provider-icon";
import { select } from "../state/bind";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { Tooltip, TooltipContent, TooltipView } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type ComposerTrackerPicker = { provider: string; icon: IconName; label: string; open: () => void };

export type ComposerAttachmentControlsProps = {
  isVSCode: boolean;
  footerIconButtonClass: string;
  iconSizeClass: string;
  handlePickLocalFiles: () => void;
  openGitHubPicker: () => void;
  repositoryProvider?: string | null;
  trackerPickers?: readonly ComposerTrackerPicker[];
  onOpenSettings?: () => void;
  onMenuOpenChange?: (open: boolean) => void;
  onOpenMobileSheet?: () => void;
  attachGuests?: readonly GuestAttachItem[];
  onOpenGuestAttach?: (guestId: string) => void;
  filesOnly?: boolean;
  sourceControlProvider?: (id: string) => SourceControlProviderDescriptor | undefined;
  testID?: string;
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

const later = (run: () => void) => {
  requestAnimationFrame(() => run());
};

export const repositoryDescriptorOf = (
  registered: ReadonlyMap<string, SourceControlProviderDescriptor>,
  provider: string | null | undefined,
): SourceControlProviderDescriptor => {
  const id = provider ?? "github";
  const known = registered.get(id);
  if (known) return known;
  const fallback = unknownProviderDescriptor(id);
  return id === "github" ? { ...fallback, label: "GitHub", icon: { sprite: "github" } } : fallback;
};

export function ComposerAttachmentControls(props: ComposerAttachmentControlsProps) {
  const registeredProviders = select(useSourceControlProviderRegistry, (state) => state.byId);
  const repositoryDescriptor = () => props.sourceControlProvider?.(props.repositoryProvider ?? "github")
    ?? repositoryDescriptorOf(registeredProviders(), props.repositoryProvider);
  const filesOnly = () => props.filesOnly === true;
  const control = computed(() => props.onOpenMobileSheet && !filesOnly() ? "sheet" : props.isVSCode || filesOnly() ? "files" : "menu");
  const hasSettings = computed(() => Boolean(props.onOpenSettings));
  const iconClass = () => `${props.iconSizeClass} text-current`;
  // React's label inside an HTML button collapses the double space an unknown (empty) provider
  // name leaves; an NSH text keeps it, so the label collapses it itself.
  const linkLabel = () => composedLinkLabel().replace(/\s+/g, " ").trim();
  const composedLinkLabel = () => {
    const descriptor = repositoryDescriptor();
    const provider = descriptor.label;
    switch (descriptor.terminology.changeRequest) {
      case "mergeRequest":
        return t("chat.chatInput.actions.linkRepositoryItem.mergeRequest", { provider });
      case "change":
        return t("chat.chatInput.actions.linkRepositoryItem.change", { provider });
      default:
        return t("chat.chatInput.actions.linkRepositoryItem.pullRequest", { provider });
    }
  };

  return (
    <View testID={props.testID} class="flex items-center gap-x-1.5">
      <View class="relative flex-row">
        {control() === "sheet" ? (
          <View
            testID={part(props.testID, "add")}
            role="button"
            accessibilityLabel={t("chat.chatInput.actions.addAttachment")}
            onPress={() => props.onOpenMobileSheet?.()}
            class={props.footerIconButtonClass}
          >
            <Icon name="add-circle" class={iconClass()} />
          </View>
        ) : control() === "files" ? (
          <Tooltip side="top" sideOffset={8} content={<Text>{t("chat.chatInput.actions.attachFiles")}</Text>}>
            <TooltipPressable
              testID={part(props.testID, "attach-files")}
              role="button"
              accessibilityLabel={t("chat.chatInput.actions.attachFiles")}
              onPress={() => props.handlePickLocalFiles()}
              class={props.footerIconButtonClass}
            >
              <Icon name="attachment-2" class={iconClass()} />
            </TooltipPressable>
          </Tooltip>
        ) : (
          <DropdownMenu
            testID={part(props.testID, "menu")}
            side="top"
            align="start"
            onOpenChange={(open) => props.onMenuOpenChange?.(open)}
            trigger={
              <TooltipView
                testID={part(props.testID, "add")}
                role="button"
                focusable
                accessibilityLabel={t("chat.chatInput.actions.addAttachment")}
                class={props.footerIconButtonClass}
                tooltip={
                  <TooltipContent testID={part(props.testID, "add-tooltip")} side="top" sideOffset={8}>
                    <Text>{t("chat.chatInput.actions.addAttachment")}</Text>
                  </TooltipContent>
                }
              >
                <Icon name="add-circle" class={iconClass()} />
              </TooltipView>
            }
          >
            <DropdownMenuItem
              testID={part(props.testID, "item-files")}
              accessibilityLabel={t("chat.chatInput.actions.attachFiles")}
              onSelect={() => later(props.handlePickLocalFiles)}
            >
              <Icon name="attachment-2" class="size-3.5 text-muted-foreground" />
              <Text>{t("chat.chatInput.actions.attachFiles")}</Text>
            </DropdownMenuItem>
            <DropdownMenuItem
              testID={part(props.testID, "item-repository")}
              accessibilityLabel={linkLabel()}
              onSelect={() => later(props.openGitHubPicker)}
            >
              <ProviderIcon descriptor={repositoryDescriptor()} className="size-3.5 text-muted-foreground" />
              <Text>{linkLabel()}</Text>
            </DropdownMenuItem>
            {(props.trackerPickers ?? []).map((picker) => (
              <DropdownMenuItem
                testID={part(props.testID, `item-tracker-${picker.provider}`)}
                accessibilityLabel={picker.label}
                onSelect={() => later(picker.open)}
              >
                <Icon name={picker.icon} class="text-muted-foreground" />
                <Text>{picker.label}</Text>
              </DropdownMenuItem>
            ))}
            {(props.attachGuests ?? []).map((guest) => (
              <DropdownMenuItem
                testID={part(props.testID, `item-guest-${guest.id}`)}
                accessibilityLabel={guest.name}
                onSelect={() => later(() => props.onOpenGuestAttach?.(guest.id))}
              >
                <GuestIcon icon={guest.icon} iconSrc={guest.iconSrc} class="size-4" />
                <Text>{guest.name}</Text>
              </DropdownMenuItem>
            ))}
          </DropdownMenu>
        )}
      </View>

      {hasSettings() ? (
        <Tooltip side="top" sideOffset={8} content={<Text>{t("chat.chatInput.actions.modelAgentSettings")}</Text>}>
          <TooltipPressable
            testID={part(props.testID, "settings")}
            role="button"
            accessibilityLabel={t("chat.chatInput.actions.modelAgentSettings")}
            onPress={() => props.onOpenSettings?.()}
            class={props.footerIconButtonClass}
          >
            <Icon name="ai-agent" class={iconClass()} />
          </TooltipPressable>
        </Tooltip>
      ) : null}
    </View>
  );
}
