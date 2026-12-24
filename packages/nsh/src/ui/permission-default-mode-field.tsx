import { computed, Image, Text, View } from "nsh";
import type { JSX } from "nsh";

import { updateDesktopSettings } from "@/lib/persistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { displayedPermissionMode, type PermissionMode } from "@/stores/utils/permissionAutoAccept";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { icons } from "./icons";
import { SettingsInlineLink } from "./jev-access-note";
import { SettingsChipGroup, SettingsFieldRow } from "./settings-section";

const MODE_ICON = {
  ask: { icon: "shield-user", color: undefined },
  safety: { icon: "shield-star", color: "text-status-success" },
  auto: { icon: "shield-check", color: "text-status-info" },
} as const satisfies Record<PermissionMode, { icon: keyof typeof icons; color: string | undefined }>;

export type PermissionDefaultModeFieldProps = {
  agentName?: string;
  safetyAvailable?: boolean;
  classifierProviderName?: string | null;
  allowedPermissionModes?: readonly PermissionMode[] | null;
  permissionModeForced?: boolean;
  managedByText?: string;
  openClassificationProviders?: () => void;
  selectAgent?: (agentName: string) => void;
  testID?: string;
};

export function PermissionDefaultModeField(props: PermissionDefaultModeFieldProps) {
  const mode = select(useUIStore, (state) => state.permissionDefaultMode);

  const handleChange = (value: PermissionMode) => {
    useUIStore.getState().setPermissionDefaultMode(value);
    void updateDesktopSettings({ permissionDefaultMode: value });
  };

  const openAgentPermissions = () => {
    const agent = props.agentName ?? useConfigStore.getState().currentAgentName;
    if (agent) props.selectAgent?.(agent);
    useUIStore.getState().requestSettingsJump("agents", "agents.permissions");
  };

  const openProviders = () => props.openClassificationProviders?.();

  const safetyAvailable = () => props.safetyAvailable === true;
  const allowed = () => props.allowedPermissionModes ?? null;
  const forced = () => props.permissionModeForced === true;
  const providerName = () => props.classifierProviderName ?? null;
  const shown = () => displayedPermissionMode(mode(), safetyAvailable(), allowed());

  const explanationText = (value: PermissionMode): string => {
    if (value === "safety") {
      const provider = providerName();
      return provider
        ? t("settings.sessions.permissions.explain.safetyVia", { provider })
        : t("settings.sessions.permissions.explain.safety");
    }
    return value === "auto" ? t("settings.sessions.permissions.explain.auto") : t("settings.sessions.permissions.explain.ask");
  };

  const withLink = (text: string, link: string, onPress: () => void): JSX.Element => (
    <View class="flex-row flex-wrap items-baseline gap-x-1">
      <Text>{text}</Text>
      <SettingsInlineLink focusable={false} onClick={onPress}>{link}</SettingsInlineLink>
    </View>
  );

  const explanation = (value: PermissionMode): JSX.Element => {
    if (value === "safety" && !safetyAvailable()) {
      return withLink(t("settings.sessions.permissions.explain.safetyUnavailable"), t("settings.jevAccess.setUp"), openProviders);
    }
    if (value === "safety") return withLink(explanationText("safety"), t("settings.jevAccess.manage"), openProviders);
    return withLink(explanationText(value), t("settings.sessions.permissions.agentPermissionsLink"), openAgentPermissions);
  };

  const chip = (value: PermissionMode, label: string) => {
    const { icon, color } = MODE_ICON[value];
    return {
      value,
      label: (
        <View class="flex-row items-center gap-1.5">
          <Image
            src={icons[icon]}
            accessibilityElementsHidden
            class={`size-3.5 tint-current ${value === shown() && color ? color : ""}`}
          />
          <Text>{label}</Text>
        </View>
      ),
      tooltip: explanation(value),
      disabled: forced() || (value === "safety" && !safetyAvailable()),
    };
  };

  const options = computed(() => {
    const modes = allowed();
    return [
      chip("ask", t("settings.sessions.permissions.mode.ask")),
      chip("safety", t("settings.sessions.permissions.mode.safety")),
      chip("auto", t("settings.sessions.permissions.mode.auto")),
    ].filter((option) => option.value === "ask" || !modes || modes.includes(option.value));
  });

  return (
    <SettingsFieldRow
      testID={props.testID}
      settingsItem="sessions.permission-default"
      label={t("settings.sessions.permissions.defaultMode")}
      description={allowed() || forced() ? props.managedByText : undefined}
      info={
        <View class="flex-col gap-1.5">
          <Text>{explanationText(shown())}</Text>
          <Text>{t("settings.sessions.permissions.defaultModeInfo")}</Text>
        </View>
      }
    >
      <SettingsChipGroup
        testID={props.testID ? `${props.testID}-modes` : undefined}
        accessibilityLabel={t("settings.sessions.permissions.defaultMode")}
        value={shown()}
        onChange={handleChange}
        options={options()}
      />
    </SettingsFieldRow>
  );
}
