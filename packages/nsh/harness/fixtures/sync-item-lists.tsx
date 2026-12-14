import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import uk from "../../src/lib/i18n/catalogs/uk.json";
import { SyncItemLists } from "../../src/ui/sync-item-lists";
import { syncItemListsStates } from "../../src/ui/sync-item-lists.states";
import { probe } from "../probe";

export function SyncItemListsFixture() {
  addTranslations({ uk });
  setLocale("uk");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {syncItemListsStates.map(({ id, width, direction, open, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SyncItemLists
            {...props}
            testID={id}
            defaultOpen={open}
            onOpenChange={(next) => probe(`${id}:${next ? "open" : "close"}`)()}
          />
        </View>
      ))}
    </View>
  );
}
