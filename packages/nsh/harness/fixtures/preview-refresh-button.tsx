import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { PreviewRefreshButton } from "../../src/ui/preview-refresh-button";
import {
  PREVIEW_REFRESH_DURATION,
  PREVIEW_REFRESH_LOCALE,
  previewRefreshButtonStates,
} from "../../src/ui/preview-refresh-button.states";
import { probe } from "../probe";

export function PreviewRefreshButtonFixture() {
  const ready = signal(false);
  void showLocale(PREVIEW_REFRESH_LOCALE).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-16 py-4 text-foreground">
      {ready() && previewRefreshButtonStates.map(({ id, width, direction, className, rejects }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
          <PreviewRefreshButton
            testID={id}
            className={className}
            onRefresh={() => {
              probe(`${id}:onRefresh`)();
              return new Promise<void>((resolve, reject) => {
                setTimeout(() => {
                  if (rejects) reject(new Error("Refresh failed"));
                  else resolve();
                }, PREVIEW_REFRESH_DURATION);
              });
            }}
          />
        </View>
      ))}
    </View>
  );
}
