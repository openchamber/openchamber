import { SkillsCatalogRows } from "@/components/sections/skills/catalog/SkillsCatalogRows";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { catalogItemKey, skillsCatalogRowsStates } from "../../../src/ui/skills-catalog-rows.states";
import type { SkillsCatalogRowsState } from "../../../src/ui/skills-catalog-rows.states";
import { Tag } from "./tag";

function FixtureCatalog({ state }: { state: SkillsCatalogRowsState }) {
  const { t } = useI18n();
  const virtual = state.mode === "virtual";
  return (
    <div
      data-testid={`${state.id}-frame`}
      className="overflow-hidden"
      dir={state.direction}
      style={{ width: state.width, height: state.height }}
    >
      <div
        className={virtual ? "overlay-scrollbar-target h-full overflow-y-auto [scrollbar-width:none] [overflow-anchor:none]" : undefined}
      >
        <Tag id={state.id}>
          <SkillsCatalogRows
            items={state.items}
            itemKey={catalogItemKey}
            renderRow={(item) => {
              if (virtual && item !== state.items[0] && item !== state.items[1]) {
                return <div style={{ height: item === state.items.at(-1) ? 84 : 83 }} />;
              }
              return (
                <div
                  data-testid={`${state.id}-${item.skillName}`}
                  className="px-2 py-2 text-start text-[13px] leading-[18px]"
                  style={{ height: virtual ? 83 : undefined }}
                >
                  {state.width === 160 && item === state.items[0] ? t("settings.skills.catalog.page.empty.noSkillsDescription") : item.skillName}
                </div>
              );
            }}
          />
        </Tag>
      </div>
    </div>
  );
}

export function SkillsCatalogRowsFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 p-4">
        {skillsCatalogRowsStates.map((state) => <FixtureCatalog key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
