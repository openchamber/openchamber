import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { InProgressOperationBanner } from "../../src/ui/in-progress-operation-banner";
import {
  inProgressOperationBannerColumns,
  inProgressOperationBannerLocale,
} from "../../src/ui/in-progress-operation-banner.states";
import { probe } from "../probe";

function operationHandler(name: string, hold: boolean | undefined) {
  const record = probe(name);
  return async () => {
    record();
    if (hold) await new Promise<void>(() => {});
  };
}

export function InProgressOperationBannerFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(inProgressOperationBannerLocale);
  return () => locale() === inProgressOperationBannerLocale ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {inProgressOperationBannerColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props, resolveWithAI, holdOperation }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <InProgressOperationBanner
                {...props}
                testID={id}
                onContinue={operationHandler(`${id}:onContinue`, holdOperation)}
                onAbort={operationHandler(`${id}:onAbort`, holdOperation)}
                onResolveWithAI={resolveWithAI ? probe(`${id}:onResolveWithAI`) : undefined}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  ) : null;
}
