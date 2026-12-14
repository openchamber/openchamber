import { host, platform, View } from "nsh";

import fontUrl from "../../units/font-artifact/LiberationSans-Regular.ttf?url";
import { showLocale } from "../../src/lib/i18n";
import { FontArtifact } from "../../src/ui/font-artifact";
import {
  fontArtifactFixtureLocale,
  fontArtifactInvalidSrc,
  fontArtifactPendingSrc,
  fontArtifactStates,
} from "../../src/ui/font-artifact.states";
import { probe } from "../probe";

const sources = { valid: fontUrl, invalid: fontArtifactInvalidSrc, pending: fontArtifactPendingSrc };

export function FontArtifactFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(fontArtifactFixtureLocale);
  return (
    <View testID="fixture" class="w-[1232px] flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground">
      {fontArtifactStates.map(({ id, width, height, direction, source, props }) => (
        <View testID={`${id}-frame`} class="shrink-0" style={{ width, height, direction }}>
          <FontArtifact testID={id} {...props} src={sources[source]} fontFace={source === "pending" ? "loading" : undefined} />
        </View>
      ))}
    </View>
  );
}
