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

const DENIED_SRC = "https://openchamber.invalid/api/fs/raw?path=Specimen.ttf";

async function loadBytes(path: string) {
  probe(`load:${path}`)();
  const response = await fetch(fontUrl);
  return new Uint8Array(await response.arrayBuffer());
}

export function FontArtifactFixture() {
  if (host.params.source === "bytes") {
    return (
      <View testID="fixture" class="h-[500px] w-[1200px] bg-background text-foreground">
        <FontArtifact testID="font-artifact-bytes" src={DENIED_SRC} path="fonts/Specimen.ttf" loadBytes={loadBytes} name="Specimen.ttf" sizeBytes={139512} />
      </View>
    );
  }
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
