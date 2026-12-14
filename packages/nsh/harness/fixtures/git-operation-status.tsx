import { host, platform, signal, View } from "nsh";

import { GitOperationStatus } from "../../src/ui/git-operation-status";
import { gitOperationStatusColumns } from "../../src/ui/git-operation-status.states";
import { showLocale } from "../../src/lib/i18n";
import { probe } from "../probe";

export function GitOperationStatusFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.locale === "ar") void showLocale("ar");
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {gitOperationStatusColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => {
            const checking = signal(props.entry?.checking ?? false);
            const check = (action: "onRefresh" | "onCancel") => () => {
              probe(`${id}:${action}`)();
              checking.set(true);
            };
            return (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <GitOperationStatus
                  testID={id}
                  className={props.className}
                  entry={props.entry && { ...props.entry, checking: checking() }}
                  onRefresh={check("onRefresh")}
                  onCancel={check("onCancel")}
                />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
