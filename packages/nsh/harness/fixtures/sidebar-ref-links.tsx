import { host, View } from "nsh";
import { t as catalogText } from "nsh/i18n";

import { loadLocale, t } from "../../src/lib/i18n";
import { SidebarRefLinks } from "../../src/ui/sidebar-ref-links";
import { completedStatusKey, referenceItems, sidebarRefLinksStates } from "../../src/ui/sidebar-ref-links.states";
import { probe } from "../probe";

export function SidebarRefLinksFixture() {
  void loadLocale("ar");
  const openTrackerItem = host.params.externalFallback === "true" ? undefined
    : (...args: [string, string | null, object]) => probe(JSON.stringify(args))();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sidebarRefLinksStates.map(({ id, width, direction, directory, outsideRepositories, items }) => (
        <View testID={`${id}-frame`} class="text-[12px] leading-[16px] antialiased" style={{ width, direction }}
          focusable={false} onPress={probe("parent")}>
          <SidebarRefLinks
            testID={id}
            items={referenceItems(items, direction === "rtl" ? catalogText(completedStatusKey, { locale: "ar" }) : t(completedStatusKey))}
            directory={directory}
            outsideRepositories={outsideRepositories}
            openTrackerItem={openTrackerItem}
          />
        </View>
      ))}
    </View>
  );
}
