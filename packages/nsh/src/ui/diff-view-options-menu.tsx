import { Text } from "nsh";
import type { DiffViewMode } from "@/components/chat/message/types";

import { t } from "../lib/i18n";
import { ToolbarButton } from "./action-toolbar/action-toolbar";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type DiffViewFoldedReview = {
  step: string;
  onStartReview?: () => void;
  reviewSubmitting?: boolean;
  onOpenWalkthrough?: () => void;
};

export type DiffViewOptionsMenuProps = {
  unreviewedOnly?: boolean;
  onChangeUnreviewedOnly?: (enabled: boolean) => void;
  showAllRepositories?: boolean;
  onChangeShowAllRepositories?: (enabled: boolean) => void;
  diffWrapLines: boolean;
  onToggleWrapLines: () => void;
  diffHideWhitespace: boolean;
  onToggleHideWhitespace: () => void;
  currentLayoutForAllFiles: "inline" | "side-by-side" | null;
  onLayoutChange: (mode: DiffViewMode) => void;
  showExpandCollapseAll?: boolean;
  anyExpanded?: boolean;
  onToggleExpandCollapseAll?: () => void;
  showWalkthrough?: boolean;
  onOpenWalkthrough?: () => void;
  foldedReview?: DiffViewFoldedReview;
  reviewFolded?: boolean;
  testID?: string;
};

const ITEM_LABEL = "min-w-0 truncate text-[13.5px] leading-[20px] text-foreground";

export function DiffViewOptionsMenu(props: DiffViewOptionsMenuProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const sideBySide = props.currentLayoutForAllFiles === "side-by-side";
    const folded = props.reviewFolded && props.foldedReview ? props.foldedReview : null;
    const walkthroughItem = props.showWalkthrough && props.onOpenWalkthrough ? props.onOpenWalkthrough : folded?.onOpenWalkthrough;
    const label = t("diffView.actions.viewOptions");
    // React's DropdownMenuTrigger asChild over ToolbarButton: the button itself is the trigger, so the
    // keyboard focus (and React's focus fill) lands on it. Inside a wrapper view the focus went to the
    // wrapper instead, a second tab stop with no button behind it, and the button showed no focus state.
    return (
      <DropdownMenu
        testID={id("menu")}
        align="end"
        contentClass="min-w-52"
        trigger={
          <ToolbarButton
            id={props.testID ?? "diff-view-options"}
            label={label}
            icon="equalizer-2"
            tooltip={
              <TooltipContent side="bottom" sideOffset={6} testID={id("tooltip")}>
                <Text>{label}</Text>
              </TooltipContent>
            }
          />
        }
      >
        {folded?.onStartReview ? (
          <DropdownMenuItem testID={id("review")} disabled={folded.reviewSubmitting} onSelect={folded.onStartReview} class="items-center gap-2">
            <Icon
              name={folded.reviewSubmitting ? "loader-4" : "search-eye"}
              class={folded.reviewSubmitting ? "size-4 animate-spin motion-reduce:animate-none text-muted-foreground" : "size-4 text-muted-foreground"}
            />
            <Text class={ITEM_LABEL}>{t("chat.work.reviewHint.aiReview")}</Text>
          </DropdownMenuItem>
        ) : null}
        {walkthroughItem ? (
          <DropdownMenuItem testID={id("walkthrough")} onSelect={walkthroughItem} class="items-center gap-2">
            <Icon name="route" class="size-4 text-muted-foreground" />
            <Text class={ITEM_LABEL}>{t("walkthrough.action.open")}</Text>
          </DropdownMenuItem>
        ) : null}
        {walkthroughItem || folded?.onStartReview ? <DropdownMenuSeparator /> : null}
        {props.unreviewedOnly !== undefined ? (
          <DropdownMenuCheckboxItem
            testID={id("unreviewed")}
            checked={props.unreviewedOnly}
            onCheckedChange={(checked) => props.onChangeUnreviewedOnly?.(checked)}
            closeOnSelect
            icon="filter-3"
            label={t("diffView.reviewed.unreviewedOnly")}
          />
        ) : null}
        {props.showAllRepositories !== undefined ? (
          <DropdownMenuCheckboxItem
            testID={id("all-repositories")}
            checked={props.showAllRepositories}
            onCheckedChange={(checked) => props.onChangeShowAllRepositories?.(checked)}
            closeOnSelect
            label={t("gitView.repositories.showAllRepositories")}
          />
        ) : null}
        <DropdownMenuItem testID={id("wrap")} onSelect={props.onToggleWrapLines} class="items-center gap-2">
          <Icon name="text-wrap" class="size-4" />
          <Text class={ITEM_LABEL}>{t("diffView.actions.wrapLines")}</Text>
          {props.diffWrapLines ? <Icon name="check" testID={id("wrap-check")} class="ms-auto size-4 text-foreground" /> : null}
        </DropdownMenuItem>
        <DropdownMenuItem testID={id("whitespace")} onSelect={props.onToggleHideWhitespace} class="items-center gap-2">
          <Icon name="space" class="size-4 text-muted-foreground" />
          <Text class={ITEM_LABEL}>{t("diffView.actions.hideWhitespace")}</Text>
          {props.diffHideWhitespace ? <Icon name="check" testID={id("whitespace-check")} class="ms-auto size-4 text-foreground" /> : null}
        </DropdownMenuItem>
        {props.currentLayoutForAllFiles ? (
          <DropdownMenuItem
            testID={id("side-by-side")}
            onSelect={() => props.onLayoutChange(sideBySide ? "unified" : "side-by-side")}
            class="items-center gap-2"
          >
            <Icon name="layout-column" class="size-4 text-muted-foreground" />
            <Text class={ITEM_LABEL}>{t("diffView.layout.sideBySide")}</Text>
            {sideBySide ? <Icon name="check" testID={id("side-by-side-check")} class="ms-auto size-4 text-foreground" /> : null}
          </DropdownMenuItem>
        ) : null}
        {props.showExpandCollapseAll && props.onToggleExpandCollapseAll ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem testID={id("expand")} onSelect={props.onToggleExpandCollapseAll} class="items-center gap-2">
              <Icon name="expand-up-down" class="size-4 text-muted-foreground" />
              <Text class={ITEM_LABEL}>{props.anyExpanded ? t("diffView.actions.collapseAll") : t("diffView.actions.expandAll")}</Text>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenu>
    );
  };
}
