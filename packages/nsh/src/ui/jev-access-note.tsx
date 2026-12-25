import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { openClassificationProviders, useClassifierSourceName } from "@/components/sections/classification/classifierSources";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { SETTINGS_HELPER_CLASS } from "./settings-section";

export const SETTINGS_LINK_CLASS =
  "cursor-pointer text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none";

export type SettingsInlineLinkProps = {
  focusable?: boolean;
  onClick: () => void;
  children: JSX.Element;
  testID?: string;
  textClass?: string;
};

export function SettingsInlineLink(props: SettingsInlineLinkProps) {
  return (
    <View
      testID={props.testID}
      role="button"
      focusable={props.focusable}
      onPress={() => props.onClick()}
      class={`${SETTINGS_LINK_CLASS} max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:justify-center group`}
    >
      <Text class={cx("underline decoration-muted-foreground underline-offset-4 group-hover:decoration-foreground group-focus-visible:decoration-foreground", props.textClass ?? "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]")}>
        {props.children}
      </Text>
    </View>
  );
}

export type JevAccessNoteProps = {
  available?: boolean;
  jevAvailable?: boolean;
  enterpriseMode?: boolean;
  sourceName?: string | null;
  openClassificationProviders?: () => void;
  testID?: string;
};

function liveJevAccess(): () => JevAccessNoteProps {
  const available = select(useRoutingStore, (state) => state.available);
  const jevAvailable = select(useRoutingStore, (state) => state.jevAvailable);
  const effective = select(useRoutingStore, (state) => state.classifier?.effective ?? null);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const sourceName = useHook(() => useClassifierSourceName(effective()));
  return () => ({
    available: available(),
    jevAvailable: jevAvailable(),
    enterpriseMode: enterpriseMode(),
    sourceName: sourceName(),
    openClassificationProviders,
  });
}

export function JevAccessNote(given: JevAccessNoteProps = {}) {
  const live = given.available === undefined ? liveJevAccess() : null;
  return () => {
    const props: JevAccessNoteProps = live ? { ...live(), testID: given.testID } : given;
    if (!props.available) return null;

    return (
      <Text testID={props.testID} class={`${SETTINGS_HELPER_CLASS} text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-start antialiased`}>
        {props.enterpriseMode && !props.jevAvailable ? t("settings.jevAccess.enterprise") : (
          <>
            {props.jevAvailable && props.sourceName
              ? t("settings.jevAccess.via", { provider: props.sourceName })
              : t("settings.jevAccess.missing")}{" "}
            <SettingsInlineLink
              testID={props.testID ? `${props.testID}-link` : undefined}
              onClick={() => props.openClassificationProviders?.()}
            >
              {props.jevAvailable ? t("settings.jevAccess.manage") : t("settings.jevAccess.setUp")}
            </SettingsInlineLink>
          </>
        )}
      </Text>
    );
  };
}
