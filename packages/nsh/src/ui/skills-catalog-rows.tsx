import { List, View } from "nsh";
import type { JSX } from "nsh";
import type { SkillsCatalogItem } from "@/lib/api/types";

export type SkillsCatalogRowsProps = {
  items: SkillsCatalogItem[];
  itemKey: (item: SkillsCatalogItem) => string;
  renderRow: (item: SkillsCatalogItem) => JSX.Element;
  hasScrollViewport?: boolean;
  testID?: string;
};

const VIRTUAL_CATALOG_MIN_ROWS = 100;
const ESTIMATED_ROW_HEIGHT = 84;
const DIVIDER = "border-b border-surface-subtle";

export function SkillsCatalogRows(props: SkillsCatalogRowsProps) {
  const key = (item: SkillsCatalogItem) => props.itemKey(item);
  const divider = (index: number) => index < props.items.length - 1 ? DIVIDER : "";
  return (
    <View testID={props.testID} class="w-full shrink-0">
      <If when={props.items.length < VIRTUAL_CATALOG_MIN_ROWS} else={
        <If when={props.hasScrollViewport !== false} else={
          <View style={{ height: props.items.length * ESTIMATED_ROW_HEIGHT }} />
        }>
          <List
            class="w-full shrink-0"
            each={props.items}
            keyExtractor={key}
            estimatedItemSize={ESTIMATED_ROW_HEIGHT}
            viewport="parent"
            scrollbar={false}
          >
            {(item, index) => (
              <View class={divider(index())}>
                <Each of={[item()]} key={key}>
                  {(current) => props.renderRow(current())}
                </Each>
              </View>
            )}
          </List>
        </If>
      }>
        <Each of={props.items} key={key}>
          {(item, index) => <View class={divider(index())}>{props.renderRow(item())}</View>}
        </Each>
      </If>
    </View>
  );
}
