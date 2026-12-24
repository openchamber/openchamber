import { context, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { cx } from "./class-names";
import { KnowledgeRowContextMenu } from "./knowledge-actions";
import type { KnowledgeMenuItem } from "./knowledge-actions";

export const KnowledgeEntryRefs = context<((entryId: string, ref: ViewRef | null) => void) | null>(null);

export type KnowledgeCardProps = {
  entryId: string;
  selected?: boolean;
  onOpen: () => void;
  label: string;
  header?: JSX.Element;
  children?: JSX.Element;
  actions?: JSX.Element;
  menuItems?: KnowledgeMenuItem[];
  footer?: JSX.Element;
  testID?: string;
};

export function KnowledgeCard(props: KnowledgeCardProps) {
  const selected = () => props.selected === true;
  const registerEntry = KnowledgeEntryRefs();
  const card = () => (
    <View
      ref={(ref) => registerEntry?.(props.entryId, ref)}
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: selected() }}
      onPress={() => props.onOpen()}
      class={cx(
        "group/knowledge flex-col gap-1 rounded-[9px] px-2.5 py-2 transition-colors",
        selected() ? "bg-interactive-selection/40" : "bg-oc-tile hover:bg-foreground/7 dark:hover:bg-foreground/[0.055]",
      )}
    >
      <View class="min-h-6 min-w-0 flex-row items-start gap-2">
        <View class="min-h-6 min-w-0 flex-1 flex-row items-center gap-1.5">{props.header}</View>
        {props.actions ? (
          <View testID={props.testID ? `${props.testID}-actions` : undefined} class="-me-1 shrink-0 flex-row items-center gap-0.5" onPress={() => undefined}>
            {props.actions}
          </View>
        ) : null}
      </View>
      {props.children}
      {props.footer ? <View class="min-w-0">{props.footer}</View> : null}
    </View>
  );
  return () => (props.menuItems && props.menuItems.length > 0
    ? <KnowledgeRowContextMenu items={props.menuItems} render={(content: JSX.Element) => content}>{card()}</KnowledgeRowContextMenu>
    : card());
}
