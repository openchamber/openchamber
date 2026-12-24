import { host, platform, Scroll, signal, Text, View } from "nsh";
import type { SkillsCatalogItem } from "@/lib/api/types";

import { t } from "../../src/lib/i18n";
import { SkillsCatalogRows } from "../../src/ui/skills-catalog-rows";
import { catalogItemKey, makeCatalogItems, skillsCatalogRowsStates } from "../../src/ui/skills-catalog-rows.states";
import type { SkillsCatalogRowsState } from "../../src/ui/skills-catalog-rows.states";
import { probe } from "../probe";

const ROW_TEXT = "text-start text-[13px] leading-[18px]";

function FixtureCatalog(props: { state: SkillsCatalogRowsState }) {
  const { state } = props;
  const renderRow = (item: SkillsCatalogItem) => {
    const virtual = state.mode === "virtual";
    if (virtual && item !== state.items[0] && item !== state.items[1]) {
      return <View style={{ height: item === state.items.at(-1) ? 84 : 83 }} />;
    }
    return (
      <View testID={`${state.id}-${item.skillName}`} class="px-2 py-2" style={{ height: virtual ? 83 : undefined }}>
        <Text class={ROW_TEXT}>
          {state.width === 160 && item === state.items[0] ? t("settings.skills.catalog.page.empty.noSkillsDescription") : item.skillName}
        </Text>
      </View>
    );
  };
  const catalog = (
    <SkillsCatalogRows
      testID={state.id}
      items={state.items}
      itemKey={catalogItemKey}
      renderRow={renderRow}
      hasScrollViewport={state.mode === "virtual"}
    />
  );
  return (
    <View testID={`${state.id}-frame`} class="overflow-hidden" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {state.mode === "virtual" ? <Scroll class="flex-1" scrollbar={false}>{catalog}</Scroll> : catalog}
    </View>
  );
}

function CatalogBehaviorFixture(props: { count: number }) {
  const items = signal(makeCatalogItems(props.count));
  const scrollY = signal(0);
  const tallFirstRow = host.params.tallFirstRow === "true";
  host.on("skills-catalog-rows:set-count", (value) => {
    const count = Number(value);
    if (Number.isSafeInteger(count) && count >= 0 && count <= 8451) items.set(makeCatalogItems(count));
  });
  return (
    <View testID="fixture" class="h-[420px] w-80 bg-background text-foreground">
      <Scroll
        testID="skills-catalog-rows-scroll"
        class="flex-1"
        scrollbar={false}
        onScroll={({ offset }) => scrollY.set(offset.y)}
      >
        <View class="h-[280px] shrink-0" />
        <SkillsCatalogRows
          items={items()}
          itemKey={catalogItemKey}
          renderRow={(item) => (
            <View
              testID={`skills-catalog-rows-live-${item.skillName}`}
              class="px-2 py-2"
              style={{ height: tallFirstRow && item.skillName === "skill-1" ? 119 : 83 }}
            >
              <Text class={ROW_TEXT}>{item.skillName}</Text>
            </View>
          )}
        />
      </Scroll>
      <View testID={`skills-catalog-rows-offset-${Math.round(scrollY())}`} class="absolute h-px w-px" />
    </View>
  );
}

export function SkillsCatalogRowsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const count = host.params.count;
  if (count !== undefined) return <CatalogBehaviorFixture count={Number(count)} />;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {skillsCatalogRowsStates.map((state) => <FixtureCatalog state={state} />)}
    </View>
  );
}
