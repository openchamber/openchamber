import { RelatedTrackerItem, TrackerItemMeta } from "@/components/references/TrackerItemMeta";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { relatedTrackerItemStates, trackerItemMetaColumns, trackerItemMetaStates } from "../../../src/ui/tracker-item-meta.states";
import { Tag, Tagger } from "./tag";

function tagRelated(row: Element, id: string) {
  row.setAttribute("data-testid", id);
  row.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-glyph`);
  const spans = row.querySelectorAll(":scope > span");
  spans[0]?.setAttribute("data-testid", `${id}-identifier`);
  spans[1]?.setAttribute("data-testid", `${id}-title`);
  spans[2]?.setAttribute("data-testid", `${id}-assignee`);
}

function tagParts(root: HTMLElement) {
  for (const { id, parent } of trackerItemMetaStates) {
    const grid = root.querySelector(`[data-testid="${id}"]`);
    if (!grid) continue;
    const parentRow = parent ? grid.querySelector(":scope > dt:first-child + dd > :is(button, span)") : null;
    if (parentRow) tagRelated(parentRow, `${id}-parent`);
    const fieldRows = Array.from(grid.querySelectorAll(":scope > dt[dir='auto']"));
    fieldRows.forEach((label, index) => {
      label.setAttribute("data-testid", `${id}-field-${index}-label`);
      label.nextElementSibling?.setAttribute("data-testid", `${id}-field-${index}-value`);
    });
  }
  for (const { id } of relatedTrackerItemStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    if (row) tagRelated(row, id);
  }
}

function FixtureContents() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className="inline-flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      <Tagger apply={tagParts} />
      <div className="flex items-start gap-3">
        {trackerItemMetaColumns.map((column, index) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map(({ id, width, direction, openable, ...props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <Tag id={id}>
                  <TrackerItemMeta {...props} onOpenIssue={openable ? () => undefined : undefined} />
                </Tag>
              </div>
            ))}
            {index === 1 ? relatedTrackerItemStates.map(({ id, width, direction, openable, ...props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <Tag id={id}>
                  <RelatedTrackerItem {...props} onOpen={openable ? () => undefined : undefined} />
                </Tag>
              </div>
            )) : null}
          </div>
        ))}
      </div>
      <button
        type="button"
        data-testid={locale === "uk" ? "tracker-item-meta-ukrainian" : "tracker-item-meta-show-ukrainian"}
        onClick={() => void setLocale("uk")}
        className="w-28 text-start typography-meta"
      >
        {t("common.language.ukrainian")}
      </button>
    </div>
  );
}

export function TrackerItemMetaFixture() {
  return (
    <I18nProvider>
      <FixtureContents />
    </I18nProvider>
  );
}
