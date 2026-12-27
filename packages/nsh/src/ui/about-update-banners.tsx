import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { UpdateInfo } from "@/lib/desktop";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";

type OfferedUpdate = { info: UpdateInfo | null; onUpdate: () => void };

export type AboutUpdateBannersProps = {
  main: (OfferedUpdate & { owner: "openchamber" | "app" | "server" }) | null;
  remoteHost: OfferedUpdate | null;
  appDownload: { version: string; url: string } | null;
  describeVersion: (version: string, beside?: string | null) => string;
  openExternalUrl?: (url: string) => void | Promise<void>;
  testID?: string;
};

const TITLE_KEYS = {
  openchamber: "settings.openchamber.about.updateBanner.available",
  app: "settings.openchamber.about.updateBanner.appAvailable",
  server: "settings.openchamber.about.updateBanner.serverAvailable",
} as const;

async function openDownload(url: string, openExternalUrl: AboutUpdateBannersProps["openExternalUrl"]) {
  try {
    const target = new URL(url.trim());
    if (target.protocol === "http:" || target.protocol === "https:") {
      if (openExternalUrl) await openExternalUrl(target.href);
      else await openUrl(target.href);
    }
  } catch {
    return;
  }
}

function Banner(props: { title: string; children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-3 rounded-lg bg-status-info-background px-3 py-2">
      <Image
        testID={props.testID && `${props.testID}-icon`}
        src={icons.download}
        accessibilityElementsHidden
        class="size-4 shrink-0 tint-current text-status-info"
      />
      <Text class="min-w-0 flex-1 text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{props.title}</Text>
      {props.children}
    </View>
  );
}

export function AboutUpdateBanners(props: AboutUpdateBannersProps) {
  const versionOf = (info: UpdateInfo | null) => props.describeVersion(info?.version || "", info?.currentVersion);
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const updateBanner = (part: "main" | "remote", offer: OfferedUpdate, owner: keyof typeof TITLE_KEYS) => (
    <Banner testID={id(part)} title={t(TITLE_KEYS[owner], { version: versionOf(offer.info) })}>
      <Button
        testID={id(`${part}-action`)}
        size="sm"
        variant="default"
        class={FOCUS_FILL}
        onPress={offer.onUpdate}
        disabled={offer.info?.installBlocked === "opencode-version"}
        label={t("settings.openchamber.about.actions.update")}
      />
    </Banner>
  );

  return () => {
    const { main, remoteHost, appDownload } = props;
    if (!main && !remoteHost && !appDownload) return null;
    return (
      <View testID={props.testID} class="gap-2 antialiased">
        {main && updateBanner("main", main, main.owner)}
        {remoteHost && updateBanner("remote", remoteHost, "server")}
        {appDownload && (
          <Banner testID={id("download")} title={t(TITLE_KEYS.app, { version: appDownload.version })}>
            <Button
              testID={id("download-action")}
              size="sm"
              variant="default"
              class={FOCUS_FILL}
              onPress={() => void openDownload(appDownload.url, props.openExternalUrl)}
              label={t("settings.openchamber.about.actions.download")}
            />
          </Banner>
        )}
      </View>
    );
  };
}
