import { signal, Text, View, type JSX, type ViewRef } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { customColor, cx, tokenFillClass } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { MICRO, UI_LABEL, type Layout, type Mark } from "./overview-model";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";

export function RowMark(props: { mark: Mark; label: string; testID?: string }) {
  return (
    <SidebarRowMarkTooltip
      label={props.label}
      testID={props.testID}
      renderTrigger={(bindings) => (
        <View
          {...bindings}
          accessibilityLabel={props.label}
          class={cx("shrink-0 items-center justify-center rounded", props.mark.color, props.mark.tint && "bg-status-warning/12 px-1 py-0.5")}
        >
          <Icon name={props.mark.icon} class="size-3" />
        </View>
      )}
    />
  );
}

export function OverviewRow(props: {
  layout: Layout;
  mark?: JSX.Element;
  title: string;
  strong?: boolean;
  plain?: boolean;
  note?: string | null;
  noteClass?: string;
  sub?: string | null;
  end?: JSX.Element | null;
  actions?: JSX.Element;
  onOpen?: () => void;
  testID?: string;
}) {
  const touch = () => props.layout === "mobile";
  const body = () => (
    <>
      <View class="min-h-6 min-w-0 flex-row items-center gap-2">
        <View class="w-4 shrink-0 flex-row justify-center">{props.mark}</View>
        <Text
          class={cx(
            "min-w-0 shrink truncate text-foreground",
            UI_LABEL,
            props.strong ? "font-semibold" : props.plain ? "font-normal" : "font-medium",
          )}
        >
          {props.title}
        </Text>
        {props.note ? <Text class={cx("shrink-0 whitespace-nowrap text-muted-foreground", MICRO, props.noteClass)}>{props.note}</Text> : null}
      </View>
      {props.sub ? (
        <Text accessibilityHint={props.sub} class={cx("truncate ps-6 text-muted-foreground", MICRO)}>
          {props.sub}
        </Text>
      ) : null}
    </>
  );
  const bodyClass = "min-w-0 flex-1 gap-0.5";
  return (
    <View testID={props.testID} class="group min-w-0 flex-row items-center gap-4 rounded-lg px-2 py-1.5">
      {props.onOpen ? (
        <View testID={props.testID ? `${props.testID}-open` : undefined} role="button" accessibilityLabel={props.title} onPress={props.onOpen} class={bodyClass}>
          {body()}
        </View>
      ) : (
        <View class={bodyClass}>{body()}</View>
      )}
      {props.end ? (
        <View class={cx("min-h-6 shrink-0 flex-row items-center gap-3 whitespace-nowrap tabular-nums text-muted-foreground", MICRO)}>
          {props.end}
        </View>
      ) : null}
      {props.actions ? (
        <View class={cx("min-h-6 shrink-0 flex-row items-center gap-1", !touch() && "opacity-70 group-hover:opacity-100 has-focus-visible:opacity-100")}>
          {props.actions}
        </View>
      ) : null}
    </View>
  );
}

export function ProjectLabel(props: { label: string; color: string | null }) {
  return (
    <View class="max-w-44 flex-row items-center gap-1.5">
      {props.color ? <View class={cx("size-1.5 shrink-0 rounded-full", tokenFillClass(props.color))} style={{ backgroundColor: customColor(props.color) }} /> : null}
      <Text class="truncate">{props.label}</Text>
    </View>
  );
}

export function Section(props: {
  label: string;
  count: string;
  hint?: string;
  action?: JSX.Element | null;
  divider?: boolean;
  sectionRef?: (node: ViewRef) => void;
  testID?: string;
  children: JSX.Element;
}) {
  return (
    <View testID={props.testID} ref={props.sectionRef} class={cx("min-w-0 gap-0.5", props.divider !== false && "border-t border-edge pt-5")}>
      <View class="mb-0.5 min-h-7 flex-row items-center gap-2 px-2">
        <Text role="header" class={cx("font-medium text-foreground", UI_LABEL)}>{props.label}</Text>
        <Text class={cx("tabular-nums text-muted-foreground", UI_LABEL)}>{props.count}</Text>
        {props.hint ? <Text class={cx("min-w-0 truncate text-muted-foreground", MICRO)}>{props.hint}</Text> : null}
        <View class="flex-1" />
        {props.action}
      </View>
      <View>{props.children}</View>
    </View>
  );
}

type BulkItem = { key: string; title: string; reason: string };
type BulkRequest = { title: string; description: string; action: string; items: BulkItem[]; leftOut: BulkItem[] };

function BulkConfirmDialog(props: { request: BulkRequest | null; onSettle: (confirmed: boolean) => void; testID?: string }) {
  const showLeftOut = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const itemLine = (item: BulkItem) => (
    <View class="min-w-0 flex-row items-baseline gap-2 py-0.5">
      <Text class={cx("min-w-0 flex-1 truncate text-foreground", UI_LABEL)}>{item.title}</Text>
      <Text class={cx("shrink-0 text-muted-foreground", MICRO)}>{item.reason}</Text>
    </View>
  );
  return (
    <Dialog
      open={props.request !== null}
      onOpenChange={(open) => {
        if (open) return;
        showLeftOut.set(false);
        props.onSettle(false);
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.request?.title ?? ""}</DialogTitle>
          <DialogDescription>{props.request?.description ?? ""}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay outerClass="max-h-64" disableHorizontal>
          {(props.request?.items ?? []).map(itemLine)}
        </ScrollableOverlay>
        {props.request && props.request.leftOut.length > 0 ? (
          <View class="gap-1">
            <View
              testID={part("left-out")}
              role="button"
              accessibilityState={{ expanded: showLeftOut() }}
              onPress={() => showLeftOut.set(!showLeftOut())}
              class={cx("flex-row items-center gap-1 self-start text-muted-foreground hover:text-foreground", MICRO)}
            >
              <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", showLeftOut() && "rotate-90 rtl:-rotate-90")} />
              <Text>{t("overview.bulk.leftOut", { count: props.request.leftOut.length })}</Text>
            </View>
            {showLeftOut() ? (
              <ScrollableOverlay outerClass="max-h-40" disableHorizontal>
                {props.request.leftOut.map(itemLine)}
              </ScrollableOverlay>
            ) : null}
          </View>
        ) : null}
        <DialogFooter>
          <Button
            testID={part("cancel")}
            size="sm"
            variant="outline"
            label={t("dialog.common.actions.cancel")}
            onPress={() => {
              showLeftOut.set(false);
              props.onSettle(false);
            }}
          />
          <Button
            testID={part("confirm")}
            size="sm"
            label={props.request?.action ?? ""}
            onPress={() => {
              showLeftOut.set(false);
              props.onSettle(true);
            }}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function useBulkConfirm(testID?: string) {
  const request = signal<BulkRequest | null>(null);
  let pending: ((confirmed: boolean) => void) | null = null;
  const settle = (confirmed: boolean) => {
    const resolve = pending;
    pending = null;
    request.set(null);
    resolve?.(confirmed);
  };
  const ask = (next: BulkRequest) => {
    pending?.(false);
    return new Promise<boolean>((resolve) => {
      pending = resolve;
      request.set(next);
    });
  };
  return { ask, dialog: <BulkConfirmDialog testID={testID} request={request()} onSettle={settle} /> };
}
