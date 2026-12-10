import { host, signal, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "../../src/ui/mobile-sheet-list/mobile-sheet-list";
import { sheetSections } from "../../src/ui/mobile-sheet-list/mobile-sheet-list.states";
import { probe } from "../probe";

function IconAction(props: { testID: string; label: string; icon: "add" | "more-2" }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      onPress={probe(`press:${props.testID}`)}
      class="size-7 items-center justify-center rounded-[7px] text-muted-foreground"
    >
      <Icon name={props.icon} class="size-4" />
    </View>
  );
}

export function MobileSheetListFixture() {
  const query = signal("");
  return (
    <View
      testID="fixture"
      class="self-start w-[360px] p-4 bg-surface-elevated text-surface-elevated-foreground antialiased"
      style={{ direction: host.params.rtl === "1" ? "rtl" : "inherit" }}
    >
      <MobileSheetSearch
        testID="sheet-search"
        value={query()}
        onChange={(next) => query.set(next)}
        placeholder="Search projects"
        actions={<IconAction testID="search-action" label="Add" icon="add" />}
      />
      <View class="px-2 pt-2">
        {sheetSections.map((section) => (
          <MobileSheetSection testID={section.id} title={section.title} hint={section.hint}>
            {section.rows.map((row) => (
              <MobileSheetRow
                testID={row.id}
                rowTestID={`${row.id}-row`}
                label={row.label}
                icon={row.icon}
                meta={row.meta}
                selected={row.selected}
                destructive={row.destructive}
                disabled={row.disabled}
                onPress={probe(`press:${row.id}`)}
                action={row.action ? <IconAction testID={`${row.id}-more`} label="More" icon="more-2" /> : undefined}
              />
            ))}
          </MobileSheetSection>
        ))}
      </View>
    </View>
  );
}
