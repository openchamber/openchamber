import { Text, View } from "nsh";
import { Button } from "nsh/base";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { SettingsFieldRow } from "./settings-section";

export type InstanceServiceUrlsProps = {
  label?: string;
  info?: { port: number | null; tunnelUrl: string | null } | null;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

function ServiceButton(props: Pick<InstanceServiceUrlsProps, "openExternalUrl" | "testID"> & {
  url: string;
  title: string;
}) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.url}
      accessibilityDescription={props.title}
      tooltip={
        <View class="rounded-md bg-popover px-2 py-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-popover-foreground">
          <Text>{props.title}</Text>
        </View>
      }
      class="max-w-full max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground antialiased transition-colors hover:text-foreground focus-visible:bg-interactive-hover"
      onPress={() => void props.openExternalUrl?.(props.url)}
    >
      <Text
        testID={props.testID ? `${props.testID}-url` : undefined}
        class="min-w-0 max-w-64 shrink truncate font-mono"
        style={{ numberOfLines: 1 }}
      >
        {props.url}
      </Text>
      <Icon name="external-link" testID={props.testID ? `${props.testID}-icon` : undefined} accessibilityElementsHidden class="size-3.5" />
    </Button>
  );
}

export function InstanceServiceUrls(props: InstanceServiceUrlsProps) {
  const applicationUrl = () => {
    const port = props.info?.port;
    return port == null ? null : `http://localhost:${port}/`;
  };
  const tunnelUrl = () => props.info?.tunnelUrl;
  const links = () => (
    <View testID={props.testID} class="min-w-0 max-w-full shrink flex-row flex-wrap items-center gap-x-4 gap-y-1">
      {applicationUrl() ? (
        <ServiceButton
          testID={props.testID ? `${props.testID}-application` : undefined}
          url={applicationUrl() ?? ""}
          title={t("settings.openchamber.about.field.applicationUrl")}
          openExternalUrl={props.openExternalUrl}
        />
      ) : null}
      {tunnelUrl() ? (
        <ServiceButton
          testID={props.testID ? `${props.testID}-tunnel` : undefined}
          url={tunnelUrl() ?? ""}
          title={t("settings.openchamber.about.field.tunnelUrl")}
          openExternalUrl={props.openExternalUrl}
        />
      ) : null}
    </View>
  );
  return () => {
    if (!applicationUrl() && !tunnelUrl()) return null;
    return props.label ? (
      <SettingsFieldRow label={props.label} alignEnd={false} controlClass="min-h-8">{links()}</SettingsFieldRow>
    ) : links();
  };
}
