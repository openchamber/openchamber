import { host, platform, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { InstanceServiceUrls } from "../../src/ui/instance-service-urls";
import { instanceServiceUrlsStates } from "../../src/ui/instance-service-urls.states";
import { probe } from "../probe";

export function InstanceServiceUrlsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {instanceServiceUrlsStates.map(({ id, width, direction, props, translatedLabel }) => (
        <View testID={`${id}-frame`} class="min-h-px" style={{ width, direction }}>
          <InstanceServiceUrls
            testID={id}
            info={props.info}
            label={translatedLabel ? t("settings.openchamber.about.field.instanceUrls") : props.label}
            openExternalUrl={(url) => probe(`${id}:${url}`)()}
          />
        </View>
      ))}
    </View>
  );
}
